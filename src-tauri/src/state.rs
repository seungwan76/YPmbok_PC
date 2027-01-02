use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Utc;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use tokio::sync::{oneshot, Notify};

use crate::telemetry::{CacheMetrics, Telemetry};

pub const ENV_KEY: &str = "GEMINI_API_KEY";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Strict upper bounds for the optional in-memory ypimg data-URL LRU cache (L1 fix).
pub const MAX_YPIMG_CACHE_BYTES: usize = 16 * 1024 * 1024; // 16 MB
pub const MAX_YPIMG_CACHE_ENTRIES: usize = 32;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedMindmap {
    pub markdown: String,
    pub document_title: String,
    #[serde(default)]
    pub saved_at: String,
}

#[derive(Debug, Clone)]
struct YpimgMeta {
    file_path: PathBuf,
    mime: String,
}

struct CachedDataUrl {
    data_url: String,
    bytes: usize,
}

struct YpimgInner {
    dir_exists_confirmed: bool,
    dir_scanned: bool,
    /// Metadata-only index (zero base64 payloads retained here).
    index: HashMap<String, YpimgMeta>,
    /// Strictly bounded LRU cache of data URLs.
    cache: HashMap<String, CachedDataUrl>,
    cache_order: VecDeque<String>,
    cache_bytes: usize,
}

impl YpimgInner {
    fn new() -> Self {
        Self {
            dir_exists_confirmed: false,
            dir_scanned: false,
            index: HashMap::new(),
            cache: HashMap::new(),
            cache_order: VecDeque::new(),
            cache_bytes: 0,
        }
    }

    fn touch_order(&mut self, key: &str) {
        if let Some(pos) = self.cache_order.iter().position(|k| k == key) {
            self.cache_order.remove(pos);
        }
        self.cache_order.push_back(key.to_string());
    }

    fn put_cache(&mut self, key: &str, data_url: String, telemetry: &Telemetry) {
        let sz = data_url.len();
        if sz > MAX_YPIMG_CACHE_BYTES {
            // Single image exceeds entire cache budget; serve from disk instead of caching.
            return;
        }
        if let Some(old) = self.cache.remove(key) {
            self.cache_bytes = self.cache_bytes.saturating_sub(old.bytes);
            if let Some(pos) = self.cache_order.iter().position(|k| k == key) {
                self.cache_order.remove(pos);
            }
        }
        while (self.cache_bytes.saturating_add(sz) > MAX_YPIMG_CACHE_BYTES
            || self.cache.len() >= MAX_YPIMG_CACHE_ENTRIES)
            && !self.cache_order.is_empty()
        {
            if let Some(evicted_key) = self.cache_order.pop_front() {
                if let Some(evicted) = self.cache.remove(&evicted_key) {
                    self.cache_bytes = self.cache_bytes.saturating_sub(evicted.bytes);
                    telemetry
                        .ypimg_cache_evictions
                        .fetch_add(1, Ordering::Relaxed);
                }
            }
        }
        self.cache_bytes = self.cache_bytes.saturating_add(sz);
        self.cache.insert(
            key.to_string(),
            CachedDataUrl {
                data_url,
                bytes: sz,
            },
        );
        self.cache_order.push_back(key.to_string());
    }

    fn get_cache(&mut self, key: &str) -> Option<String> {
        let val = self.cache.get(key).map(|e| e.data_url.clone())?;
        self.touch_order(key);
        Some(val)
    }

    fn clear_cache(&mut self) {
        self.cache.clear();
        self.cache_order.clear();
        self.cache_bytes = 0;
    }

    fn reset_all(&mut self) {
        self.dir_exists_confirmed = false;
        self.dir_scanned = false;
        self.index.clear();
        self.clear_cache();
    }
}

/// Content fingerprint replacing full duplicate markdown string (L4 fix).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ContentFingerprint {
    len: usize,
    fnv64: u64,
}

fn fingerprint_mindmap(title: &str, markdown: &str) -> ContentFingerprint {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in title.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash ^= 0u64;
    hash = hash.wrapping_mul(0x0100_0000_01b3);
    for b in markdown.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    ContentFingerprint {
        len: title.len() + 1 + markdown.len(),
        fnv64: hash,
    }
}

struct MindmapCache {
    in_memory: Option<PersistedMindmap>,
    disk_hydrated: bool,
    dirty: bool,
    last_disk_fp: Option<ContentFingerprint>,
    /// Generation bumped on every edit; single background flusher sleeps debounce then flushes.
    dirty_gen: u64,
}

pub struct AppState {
    default_data_dir: PathBuf,
    data_dir: RwLock<PathBuf>,
    pub persist_debounce_ms: u64,
    api_key: RwLock<String>,
    api_base_url: RwLock<String>,
    current_zoom: Mutex<f64>,
    last_save_dir: Mutex<Option<PathBuf>>,
    allowed_folders: Mutex<HashSet<PathBuf>>,
    ypimg: Mutex<YpimgInner>,
    mindmap: Mutex<MindmapCache>,
    flush_notify: Arc<Notify>,
    flusher_started: AtomicBool,
    flusher_shutdown: AtomicBool,
    pub folder_dialog_open: AtomicBool,
    pub http_client: reqwest::Client,
    pub key_dialog_waiter: Mutex<Option<oneshot::Sender<Option<String>>>>,
    pub telemetry: Arc<Telemetry>,
}

fn data_url_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^data:image/([a-zA-Z0-9+.-]+);base64,(.+)$").unwrap())
}

fn env_line_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?m)^\s*(export\s+)?GEMINI_API_KEY\s*=.*$").unwrap())
}

pub fn mime_from_ext(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        ".png" => Some("image/png"),
        ".jpg" | ".jpeg" => Some("image/jpeg"),
        ".webp" => Some("image/webp"),
        ".gif" => Some("image/gif"),
        ".svg" => Some("image/svg+xml"),
        _ => None,
    }
}

pub fn sanitize_ypimg_id(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    if s.len() >= 8 && s[..8].eq_ignore_ascii_case("ypimg://") {
        s = s[8..].to_string();
    } else if s.len() >= 8 && s[..2] == *"./" && s[2..8].eq_ignore_ascii_case("ypimg/") {
        s = s[8..].to_string();
    } else if s.len() >= 8 && s[..2] == *".\\" && s[2..8].eq_ignore_ascii_case("ypimg\\") {
        s = s[8..].to_string();
    } else if s.len() >= 6
        && (s[..6].eq_ignore_ascii_case("ypimg/") || s[..6].eq_ignore_ascii_case("ypimg\\"))
    {
        s = s[6..].to_string();
    }

    let lower = s.to_ascii_lowercase();
    for ext in [".png", ".jpeg", ".jpg", ".gif", ".webp", ".svg"] {
        if lower.ends_with(ext) {
            s.truncate(s.len() - ext.len());
            break;
        }
    }

    s.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

impl AppState {
    pub fn new(default_data_dir: PathBuf, persist_debounce_ms: u64) -> Arc<Self> {
        // L9 fix: explicit connect timeout + bounded idle connection pool
        let http_client = reqwest::Client::builder()
            .user_agent("ypmbok-desktop")
            .connect_timeout(std::time::Duration::from_secs(10))
            .timeout(std::time::Duration::from_secs(600))
            .pool_max_idle_per_host(4)
            .pool_idle_timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("failed to build reqwest client");

        let state = Arc::new(Self {
            data_dir: RwLock::new(default_data_dir.clone()),
            default_data_dir,
            persist_debounce_ms,
            api_key: RwLock::new(String::new()),
            api_base_url: RwLock::new(String::new()),
            current_zoom: Mutex::new(1.0),
            last_save_dir: Mutex::new(None),
            allowed_folders: Mutex::new(HashSet::new()),
            ypimg: Mutex::new(YpimgInner::new()),
            mindmap: Mutex::new(MindmapCache {
                in_memory: None,
                disk_hydrated: false,
                dirty: false,
                last_disk_fp: None,
                dirty_gen: 0,
            }),
            flush_notify: Arc::new(Notify::new()),
            flusher_started: AtomicBool::new(false),
            flusher_shutdown: AtomicBool::new(false),
            folder_dialog_open: AtomicBool::new(false),
            http_client,
            key_dialog_waiter: Mutex::new(None),
            telemetry: Arc::new(Telemetry::new()),
        });

        let initial_key = state.read_key_from_env_file();
        if !initial_key.is_empty() {
            if let Ok(mut guard) = state.api_key.write() {
                *guard = initial_key;
            }
        }

        state
    }

    /// Starts the single background flusher task (L5 fix: eliminates per-save tokio::spawn buildup).
    pub fn ensure_background_flusher(self: &Arc<Self>) {
        if self.persist_debounce_ms == 0 {
            return;
        }
        if self
            .flusher_started
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let state = Arc::clone(self);
        let notify = Arc::clone(&self.flush_notify);
        tokio::spawn(async move {
            loop {
                notify.notified().await;
                if state.flusher_shutdown.load(Ordering::SeqCst) {
                    break;
                }
                loop {
                    let target_gen = {
                        let guard = state.mindmap.lock().unwrap();
                        if !guard.dirty {
                            None
                        } else {
                            Some(guard.dirty_gen)
                        }
                    };
                    let Some(gen) = target_gen else {
                        break;
                    };
                    tokio::time::sleep(std::time::Duration::from_millis(state.persist_debounce_ms))
                        .await;
                    if state.flusher_shutdown.load(Ordering::SeqCst) {
                        state.flush_mindmap_sync();
                        return;
                    }
                    let still_same_gen = state
                        .mindmap
                        .lock()
                        .map(|g| g.dirty && g.dirty_gen == gen)
                        .unwrap_or(false);
                    if still_same_gen {
                        state.flush_mindmap_async().await;
                        state
                            .telemetry
                            .flusher_wakeups
                            .fetch_add(1, Ordering::Relaxed);
                        break;
                    }
                }
            }
        });
    }

    pub fn shutdown_background_tasks(&self) {
        self.flusher_shutdown.store(true, Ordering::SeqCst);
        self.flush_notify.notify_waiters();
        self.flush_mindmap_sync();
    }

    // -------------------------------------------------------------------------
    // Dynamic DATA_DIR shared between PMBOK and YPmind
    // -------------------------------------------------------------------------

    pub fn default_data_dir(&self) -> &PathBuf {
        &self.default_data_dir
    }

    pub fn get_data_dir(&self) -> PathBuf {
        self.data_dir
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|_| self.default_data_dir.clone())
    }

    pub fn set_data_dir(&self, dir: PathBuf) {
        // Flush any dirty mindmap to the previous folder before switching.
        self.flush_mindmap_sync();

        if let Ok(mut guard) = self.data_dir.write() {
            *guard = dir;
        }
        // Reset YPmind caches and reload .env from new DATA_DIR.
        if let Ok(mut yp) = self.ypimg.lock() {
            yp.reset_all();
        }
        if let Ok(mut mm) = self.mindmap.lock() {
            mm.in_memory = None;
            mm.disk_hydrated = false;
            mm.dirty = false;
            mm.last_disk_fp = None;
        }
        let next_key = self.read_key_from_env_file();
        if let Ok(mut key_guard) = self.api_key.write() {
            *key_guard = next_key;
        }
        self.telemetry
            .record_event("data_dir_change", self.get_data_dir().to_string_lossy().into_owned(), None);
    }

    pub fn reset_data_dir(&self) -> PathBuf {
        let def = self.default_data_dir.clone();
        self.set_data_dir(def.clone());
        def
    }

    pub fn env_path(&self) -> PathBuf {
        self.get_data_dir().join(".env")
    }

    pub fn ypimg_dir(&self) -> PathBuf {
        self.get_data_dir().join("ypimg")
    }

    pub fn last_mindmap_path(&self) -> PathBuf {
        self.get_data_dir().join(".last_mindmap.json")
    }

    pub fn get_api_base_url(&self) -> String {
        self.api_base_url
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    // -------------------------------------------------------------------------
    // Workspace opened folders registry (used to authorize /api/workspace-file)
    // -------------------------------------------------------------------------

    pub fn register_allowed_folder(&self, folder: &Path) {
        if let Ok(canon) = fs::canonicalize(folder) {
            if canon.is_dir() {
                if let Ok(mut guard) = self.allowed_folders.lock() {
                    guard.insert(canon);
                }
            }
        }
    }

    pub fn remove_allowed_folder(&self, folder: &Path) {
        if let Ok(mut guard) = self.allowed_folders.lock() {
            if let Ok(canon) = fs::canonicalize(folder) {
                guard.remove(&canon);
            }
            guard.remove(folder);
        }
    }

    pub fn get_allowed_folders(&self) -> Vec<PathBuf> {
        self.allowed_folders
            .lock()
            .map(|g| g.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn set_api_base_url(&self, url: String) {
        if let Ok(mut guard) = self.api_base_url.write() {
            *guard = url;
        }
    }

    pub fn get_zoom(&self) -> f64 {
        self.current_zoom.lock().map(|g| *g).unwrap_or(1.0)
    }

    pub fn set_zoom(&self, factor: f64) -> f64 {
        let clamped = (factor.clamp(0.5, 2.5) * 100.0).round() / 100.0;
        if let Ok(mut guard) = self.current_zoom.lock() {
            *guard = clamped;
        }
        clamped
    }

    pub fn adjust_zoom(&self, delta: f64) -> f64 {
        self.set_zoom(self.get_zoom() + delta)
    }

    pub fn get_last_save_dir(&self) -> Option<PathBuf> {
        self.last_save_dir
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .or_else(|| Some(self.get_data_dir()))
    }

    pub fn set_last_save_dir(&self, dir: PathBuf) {
        if dir.is_dir() {
            if let Ok(mut guard) = self.last_save_dir.lock() {
                *guard = Some(dir);
            }
        }
    }

    pub fn cache_metrics(&self) -> CacheMetrics {
        let (idx_entries, cache_entries, cache_bytes) = self
            .ypimg
            .lock()
            .map(|g| (g.index.len(), g.cache.len(), g.cache_bytes))
            .unwrap_or((0, 0, 0));
        let (mm_bytes, mm_dirty) = self
            .mindmap
            .lock()
            .map(|g| {
                let bytes = g
                    .in_memory
                    .as_ref()
                    .map(|m| m.markdown.len() + m.document_title.len() + m.saved_at.len())
                    .unwrap_or(0);
                (bytes, g.dirty)
            })
            .unwrap_or((0, false));
        CacheMetrics {
            ypimg_index_entries: idx_entries,
            ypimg_cache_entries: cache_entries,
            ypimg_cache_bytes: cache_bytes,
            ypimg_cache_limit_bytes: MAX_YPIMG_CACHE_BYTES,
            ypimg_cache_evictions: self
                .telemetry
                .ypimg_cache_evictions
                .load(Ordering::Relaxed),
            mindmap_mem_bytes: mm_bytes,
            mindmap_dirty: mm_dirty,
            flusher_wakeups: self.telemetry.flusher_wakeups.load(Ordering::Relaxed),
        }
    }

    // -------------------------------------------------------------------------
    // GEMINI_API_KEY
    // -------------------------------------------------------------------------

    pub fn get_api_key(&self) -> String {
        if let Ok(guard) = self.api_key.read() {
            if !guard.trim().is_empty() {
                return guard.trim().to_string();
            }
        }
        let from_file = self.read_key_from_env_file();
        if !from_file.is_empty() {
            if let Ok(mut guard) = self.api_key.write() {
                *guard = from_file.clone();
            }
            return from_file;
        }
        std::env::var(ENV_KEY).unwrap_or_default().trim().to_string()
    }

    pub fn set_api_key(&self, key: &str) -> Result<PathBuf, String> {
        let trimmed = key.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
        if let Ok(mut guard) = self.api_key.write() {
            *guard = trimmed.clone();
        }
        self.save_key_to_env_file(&trimmed)
    }

    pub fn read_key_from_env_file(&self) -> String {
        let file = self.env_path();
        let Ok(raw) = fs::read_to_string(&file) else {
            return String::new();
        };
        let cleaned = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);
        for line in cleaned.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let without_export = trimmed
                .strip_prefix("export ")
                .unwrap_or(trimmed)
                .trim_start();
            if let Some(rest) = without_export.strip_prefix(ENV_KEY) {
                let rest = rest.trim_start();
                if let Some(val) = rest.strip_prefix('=') {
                    let val = val.trim();
                    let unquoted = if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                        || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
                    {
                        val[1..val.len() - 1].replace("\\\"", "\"")
                    } else {
                        val.to_string()
                    };
                    return unquoted.trim().to_string();
                }
            }
        }
        String::new()
    }

    pub fn save_key_to_env_file(&self, key: &str) -> Result<PathBuf, String> {
        let file = self.env_path();
        let escaped = key.replace('"', "\\\"");
        let line = format!("{ENV_KEY}=\"{escaped}\"");

        if file.exists() {
            let raw = fs::read_to_string(&file).map_err(|e| format!("Failed to read .env: {e}"))?;
            let cleaned = raw.strip_prefix('\u{FEFF}').unwrap_or(&raw);
            let next = if env_line_regex().is_match(cleaned) {
                env_line_regex().replace(cleaned, line.as_str()).into_owned()
            } else {
                let sep = if !cleaned.is_empty() && !cleaned.ends_with('\n') {
                    "\n"
                } else {
                    ""
                };
                format!("{cleaned}{sep}{line}\n")
            };
            fs::write(&file, next).map_err(|e| format!("Failed to write .env: {e}"))?;
        } else {
            if let Some(parent) = file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            fs::write(&file, format!("{line}\n"))
                .map_err(|e| format!("Failed to write .env: {e}"))?;
        }
        Ok(file)
    }

    // -------------------------------------------------------------------------
    // ypimg storage (metadata-only index + bounded LRU cache)
    // -------------------------------------------------------------------------

    pub fn clear_ypimg_cache(&self) {
        if let Ok(mut inner) = self.ypimg.lock() {
            inner.clear_cache();
        }
    }

    fn ensure_ypimg_dir_locked(ypimg_dir: &Path, inner: &mut YpimgInner) {
        if inner.dir_exists_confirmed {
            return;
        }
        if !ypimg_dir.exists() {
            let _ = fs::create_dir_all(ypimg_dir);
        }
        if ypimg_dir.exists() {
            inner.dir_exists_confirmed = true;
        }
    }

    fn ensure_dir_scanned_locked(ypimg_dir: &Path, inner: &mut YpimgInner) {
        if inner.dir_scanned {
            return;
        }
        inner.dir_scanned = true;
        Self::ensure_ypimg_dir_locked(ypimg_dir, inner);
        let Ok(entries) = fs::read_dir(ypimg_dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(ext_os) = path.extension().and_then(|s| s.to_str()) else {
                continue;
            };
            let ext_dot = format!(".{}", ext_os.to_ascii_lowercase());
            let Some(mime) = mime_from_ext(&ext_dot) else {
                continue;
            };
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let safe_id = sanitize_ypimg_id(stem);
            if safe_id.is_empty() || inner.index.contains_key(&safe_id) {
                continue;
            }
            inner.index.insert(
                safe_id,
                YpimgMeta {
                    file_path: path,
                    mime: mime.to_string(),
                },
            );
        }
    }

    pub fn save_single_image(&self, token_or_id: &str, data_url: &str) -> bool {
        let safe_id = sanitize_ypimg_id(token_or_id);
        if safe_id.is_empty() {
            return false;
        }
        let trimmed = data_url.trim();
        let ypimg_dir = self.ypimg_dir();

        let mut inner = self.ypimg.lock().unwrap();
        Self::ensure_dir_scanned_locked(&ypimg_dir, &mut inner);

        if inner.index.contains_key(&safe_id) {
            if trimmed.starts_with("data:image/") {
                inner.put_cache(&safe_id, trimmed.to_string(), &self.telemetry);
            }
            return true;
        }

        let Some(caps) = data_url_regex().captures(trimmed) else {
            return false;
        };
        let mime_subtype = caps
            .get(1)
            .map(|m| m.as_str().to_ascii_lowercase())
            .unwrap_or_default();
        let base64_data = caps.get(2).map(|m| m.as_str()).unwrap_or_default();

        let ext = if mime_subtype == "jpeg" || mime_subtype == "jpg" {
            ".jpg"
        } else if mime_subtype == "webp" {
            ".webp"
        } else if mime_subtype == "gif" {
            ".gif"
        } else if mime_subtype.contains("svg") {
            ".svg"
        } else {
            ".png"
        };
        let mime = mime_from_ext(ext).unwrap_or("image/png").to_string();

        inner.dir_exists_confirmed = false;
        Self::ensure_ypimg_dir_locked(&ypimg_dir, &mut inner);

        let file_path = ypimg_dir.join(format!("{safe_id}{ext}"));
        if !file_path.exists() {
            let Ok(bytes) = BASE64.decode(base64_data) else {
                return false;
            };
            if fs::write(&file_path, bytes).is_err() {
                return false;
            }
        }

        inner
            .index
            .insert(safe_id.clone(), YpimgMeta { file_path, mime });
        inner.put_cache(&safe_id, trimmed.to_string(), &self.telemetry);
        true
    }

    pub fn save_image_store(&self, image_store: &HashMap<String, String>) -> usize {
        let mut count = 0;
        for (token, data_url) in image_store {
            if data_url.starts_with("data:image/") && self.save_single_image(token, data_url) {
                count += 1;
            }
        }
        count
    }

    pub fn read_images_from_dir(&self) -> HashMap<String, String> {
        let ypimg_dir = self.ypimg_dir();
        let mut inner = self.ypimg.lock().unwrap();
        Self::ensure_dir_scanned_locked(&ypimg_dir, &mut inner);

        let keys_and_paths: Vec<(String, PathBuf, String)> = inner
            .index
            .iter()
            .map(|(k, m)| (k.clone(), m.file_path.clone(), m.mime.clone()))
            .collect();

        let mut store = HashMap::new();
        let mut dead_keys = Vec::new();

        for (safe_id, file_path, mime) in keys_and_paths {
            if let Some(cached) = inner.get_cache(&safe_id) {
                store.insert(format!("ypimg://{safe_id}"), cached);
                continue;
            }
            match fs::read(&file_path) {
                Ok(bytes) => {
                    let b64 = BASE64.encode(bytes);
                    let url = format!("data:{mime};base64,{b64}");
                    inner.put_cache(&safe_id, url.clone(), &self.telemetry);
                    store.insert(format!("ypimg://{safe_id}"), url);
                }
                Err(_) => {
                    dead_keys.push(safe_id);
                }
            }
        }

        for k in dead_keys {
            inner.index.remove(&k);
            inner.cache.remove(&k);
            if let Some(pos) = inner.cache_order.iter().position(|x| x == &k) {
                inner.cache_order.remove(pos);
            }
        }

        store
    }

    pub fn find_ypimg_file_by_id(&self, raw_id: &str) -> Option<(PathBuf, String)> {
        let safe_id = sanitize_ypimg_id(raw_id);
        if safe_id.is_empty() {
            return None;
        }
        let ypimg_dir = self.ypimg_dir();
        let mut inner = self.ypimg.lock().unwrap();
        Self::ensure_dir_scanned_locked(&ypimg_dir, &mut inner);

        if let Some(meta) = inner.index.get(&safe_id) {
            return Some((meta.file_path.clone(), meta.mime.clone()));
        }

        for ext in [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"] {
            let candidate = ypimg_dir.join(format!("{safe_id}{ext}"));
            if candidate.is_file() {
                let mime = mime_from_ext(ext).unwrap_or("image/png").to_string();
                inner.index.insert(
                    safe_id,
                    YpimgMeta {
                        file_path: candidate.clone(),
                        mime: mime.clone(),
                    },
                );
                return Some((candidate, mime));
            }
        }
        None
    }

    // -------------------------------------------------------------------------
    // .last_mindmap.json cache & single-task deferred persistence (L4, L5)
    // -------------------------------------------------------------------------

    pub fn hydrate_mindmap_from_disk_once(&self) {
        let path = self.last_mindmap_path();
        {
            let guard = self.mindmap.lock().unwrap();
            // Already hydrated with data, or file still absent -> skip redundant disk reads.
            if guard.disk_hydrated && (guard.in_memory.is_some() || !path.exists()) {
                return;
            }
        }
        let mut loaded_mindmap: Option<PersistedMindmap> = None;
        let mut loaded_fp: Option<ContentFingerprint> = None;
        let mut legacy_images: Option<HashMap<String, String>> = None;
        let mut should_slim_legacy = false;

        if path.exists() {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(img_obj) = val.get("imageStore").and_then(|v| v.as_object()) {
                        if !img_obj.is_empty() {
                            let mut map = HashMap::new();
                            for (k, v) in img_obj {
                                if let Some(s) = v.as_str() {
                                    map.insert(k.clone(), s.to_string());
                                }
                            }
                            if !map.is_empty() {
                                legacy_images = Some(map);
                                should_slim_legacy = true;
                            }
                        }
                    }

                    if let Some(md) = val.get("markdown").and_then(|v| v.as_str()) {
                        if !md.trim().is_empty() {
                            let title = val
                                .get("documentTitle")
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.is_empty())
                                .unwrap_or("마인드맵")
                                .to_string();
                            let saved_at = val
                                .get("savedAt")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| Utc::now().to_rfc3339());
                            loaded_fp = Some(fingerprint_mindmap(&title, md));
                            loaded_mindmap = Some(PersistedMindmap {
                                markdown: md.to_string(),
                                document_title: title,
                                saved_at,
                            });
                        }
                    }
                }
            }
        }

        if let Some(imgs) = legacy_images {
            self.save_image_store(&imgs);
        }

        let slim_snapshot = {
            let mut guard = self.mindmap.lock().unwrap();
            if guard.disk_hydrated && guard.in_memory.is_some() {
                return;
            }
            guard.disk_hydrated = true;
            if let Some(mm) = loaded_mindmap {
                guard.in_memory = Some(mm.clone());
                guard.last_disk_fp = loaded_fp;
                if should_slim_legacy {
                    Some(mm)
                } else {
                    None
                }
            } else {
                None
            }
        };

        if let Some(mm) = slim_snapshot {
            if let Ok(json) = serde_json::to_string_pretty(&mm) {
                let _ = write_file_atomic_sync(&path, json.as_bytes());
            }
        }
    }

    pub fn read_persisted_mindmap(
        &self,
        include_images: bool,
    ) -> Option<(String, String, Option<HashMap<String, String>>)> {
        self.hydrate_mindmap_from_disk_once();
        let mm = {
            let guard = self.mindmap.lock().unwrap();
            guard.in_memory.clone()
        }?;
        if mm.markdown.trim().is_empty() {
            return None;
        }
        let images = if include_images {
            Some(self.read_images_from_dir())
        } else {
            None
        };
        Some((mm.markdown, mm.document_title, images))
    }

    pub fn flush_mindmap_sync(&self) {
        let (snapshot, fp) = {
            let mut guard = self.mindmap.lock().unwrap();
            if !guard.dirty {
                return;
            }
            let Some(ref mm) = guard.in_memory else {
                return;
            };
            let fp = fingerprint_mindmap(&mm.document_title, &mm.markdown);
            if guard.last_disk_fp == Some(fp) {
                guard.dirty = false;
                return;
            }
            (mm.clone(), fp)
        };

        let path = self.last_mindmap_path();
        if let Ok(json) = serde_json::to_string_pretty(&snapshot) {
            if write_file_atomic_sync(&path, json.as_bytes()).is_ok() {
                let mut guard = self.mindmap.lock().unwrap();
                guard.last_disk_fp = Some(fp);
                if let Some(ref cur) = guard.in_memory {
                    if fingerprint_mindmap(&cur.document_title, &cur.markdown) == fp {
                        guard.dirty = false;
                    }
                }
            }
        }
    }

    pub async fn flush_mindmap_async(&self) {
        let (snapshot, fp) = {
            let mut guard = self.mindmap.lock().unwrap();
            if !guard.dirty {
                return;
            }
            let Some(ref mm) = guard.in_memory else {
                return;
            };
            let fp = fingerprint_mindmap(&mm.document_title, &mm.markdown);
            if guard.last_disk_fp == Some(fp) {
                guard.dirty = false;
                return;
            }
            (mm.clone(), fp)
        };

        let path = self.last_mindmap_path();
        if let Ok(json) = serde_json::to_string_pretty(&snapshot) {
            if write_file_atomic_async(&path, json.into_bytes()).await.is_ok() {
                let mut guard = self.mindmap.lock().unwrap();
                guard.last_disk_fp = Some(fp);
                if let Some(ref cur) = guard.in_memory {
                    if fingerprint_mindmap(&cur.document_title, &cur.markdown) == fp {
                        guard.dirty = false;
                    }
                }
            }
        }
    }

    pub async fn update_persisted_mindmap(
        self: &Arc<Self>,
        markdown: String,
        document_title: String,
        immediate_flush: bool,
    ) {
        self.hydrate_mindmap_from_disk_once();
        let doc_title = if document_title.trim().is_empty() {
            "마인드맵".to_string()
        } else {
            document_title
        };
        let next_fp = fingerprint_mindmap(&doc_title, &markdown);

        let needs_flush = {
            let mut guard = self.mindmap.lock().unwrap();
            guard.in_memory = Some(PersistedMindmap {
                markdown,
                document_title: doc_title,
                saved_at: Utc::now().to_rfc3339(),
            });
            if guard.last_disk_fp == Some(next_fp) {
                guard.dirty = false;
                false
            } else {
                guard.dirty = true;
                guard.dirty_gen = guard.dirty_gen.wrapping_add(1);
                true
            }
        };

        if !needs_flush {
            return;
        }

        if immediate_flush || self.persist_debounce_ms == 0 {
            self.flush_mindmap_async().await;
            return;
        }

        self.ensure_background_flusher();
        self.flush_notify.notify_one();
    }
}

/// Atomic file write (temp file in same folder -> rename) to prevent corruption on crash.
pub fn write_file_atomic_sync(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data");
    let tmp_path = target.with_file_name(format!(".{file_name}.tmp.{}.{}", std::process::id(), seq));
    fs::write(&tmp_path, bytes)?;
    if let Err(e) = fs::rename(&tmp_path, target) {
        // On Windows, rename fails if target exists in some older filesystems/AV locks.
        let _ = fs::remove_file(target);
        if let Err(e2) = fs::rename(&tmp_path, target) {
            let _ = fs::remove_file(&tmp_path);
            return Err(if e2.kind() != std::io::ErrorKind::Other {
                e2
            } else {
                e
            });
        }
    }
    Ok(())
}

pub async fn write_file_atomic_async(target: &Path, bytes: Vec<u8>) -> std::io::Result<()> {
    let target = target.to_path_buf();
    tokio::task::spawn_blocking(move || write_file_atomic_sync(&target, &bytes))
        .await
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ypimg_lru_evicts_and_respects_entry_cap() {
        let dir = std::env::temp_dir().join(format!(
            "ypmbok_lru_test_{}_{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let state = AppState::new(dir.clone(), 0);
        let dummy = "data:image/png;base64,iVBORw0KGgo=".to_string();
        for i in 0..(MAX_YPIMG_CACHE_ENTRIES + 10) {
            let mut inner = state.ypimg.lock().unwrap();
            inner.put_cache(&format!("img_{i}"), dummy.clone(), &state.telemetry);
        }
        let metrics = state.cache_metrics();
        assert_eq!(metrics.ypimg_cache_entries, MAX_YPIMG_CACHE_ENTRIES);
        assert!(metrics.ypimg_cache_bytes <= MAX_YPIMG_CACHE_BYTES);
        assert_eq!(metrics.ypimg_cache_evictions, 10);

        state.clear_ypimg_cache();
        let after = state.cache_metrics();
        assert_eq!(after.ypimg_cache_entries, 0);
        assert_eq!(after.ypimg_cache_bytes, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fingerprint_detects_edits_without_duplicating_markdown() {
        let a = fingerprint_mindmap("Title", "# Root\n## A");
        let b = fingerprint_mindmap("Title", "# Root\n## A");
        let c = fingerprint_mindmap("Title", "# Root\n## B");
        assert_eq!(a, b);
        assert_ne!(a, c);
    }
}
