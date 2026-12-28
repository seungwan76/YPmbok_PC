use chrono::Utc;
use serde::Serialize;
use std::collections::{BTreeMap, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

/// Hard upper bound for in-memory event ring buffer (guarantees zero telemetry leak).
pub const MAX_EVENTS: usize = 256;

/// Hard upper bound for rotating JSONL log files on disk (5 MB x 3 files = 15 MB max).
pub const MAX_LOG_FILE_BYTES: u64 = 5 * 1024 * 1024;
pub const MAX_LOG_FILES: usize = 3;

/// Fixed latency histogram buckets in milliseconds.
const BUCKET_BOUNDS_MS: [u64; 6] = [5, 20, 50, 100, 250, 1000];
const NUM_BUCKETS: usize = 7;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessMemorySnapshot {
    pub working_set_bytes: u64,
    pub private_usage_bytes: u64,
    pub peak_working_set_bytes: u64,
    pub handle_count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheMetrics {
    pub ypimg_index_entries: usize,
    pub ypimg_cache_entries: usize,
    pub ypimg_cache_bytes: usize,
    pub ypimg_cache_limit_bytes: usize,
    pub ypimg_cache_evictions: u64,
    pub mindmap_mem_bytes: usize,
    pub mindmap_dirty: bool,
    pub flusher_wakeups: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryEvent {
    pub ts: String,
    pub kind: String,
    pub detail: String,
    pub duration_ms: Option<u64>,
    pub private_mb: f64,
    pub rss_mb: f64,
}

#[derive(Debug, Clone, Default)]
struct RouteHistogram {
    count: u64,
    errors: u64,
    sum_ms: u64,
    max_ms: u64,
    req_bytes: u64,
    resp_bytes: u64,
    buckets: [u64; NUM_BUCKETS],
}

impl RouteHistogram {
    fn record(&mut self, duration_ms: u64, is_error: bool, req_b: u64, resp_b: u64) {
        self.count = self.count.saturating_add(1);
        if is_error {
            self.errors = self.errors.saturating_add(1);
        }
        self.sum_ms = self.sum_ms.saturating_add(duration_ms);
        if duration_ms > self.max_ms {
            self.max_ms = duration_ms;
        }
        self.req_bytes = self.req_bytes.saturating_add(req_b);
        self.resp_bytes = self.resp_bytes.saturating_add(resp_b);

        let mut placed = false;
        for (idx, bound) in BUCKET_BOUNDS_MS.iter().enumerate() {
            if duration_ms <= *bound {
                self.buckets[idx] = self.buckets[idx].saturating_add(1);
                placed = true;
                break;
            }
        }
        if !placed {
            self.buckets[NUM_BUCKETS - 1] = self.buckets[NUM_BUCKETS - 1].saturating_add(1);
        }
    }

    fn percentile_upper_ms(&self, quantile: f64) -> u64 {
        if self.count == 0 {
            return 0;
        }
        let target = ((self.count as f64) * quantile).ceil().max(1.0) as u64;
        let mut cumulative = 0u64;
        for (idx, count) in self.buckets.iter().enumerate() {
            cumulative += *count;
            if cumulative >= target {
                return if idx < BUCKET_BOUNDS_MS.len() {
                    BUCKET_BOUNDS_MS[idx]
                } else {
                    self.max_ms
                };
            }
        }
        self.max_ms
    }

    fn to_summary(&self) -> RouteLatencySummary {
        RouteLatencySummary {
            count: self.count,
            errors: self.errors,
            avg_ms: if self.count > 0 {
                (self.sum_ms as f64 / self.count as f64 * 100.0).round() / 100.0
            } else {
                0.0
            },
            p50_ms: self.percentile_upper_ms(0.50),
            p95_ms: self.percentile_upper_ms(0.95),
            max_ms: self.max_ms,
            req_bytes: self.req_bytes,
            resp_bytes: self.resp_bytes,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteLatencySummary {
    pub count: u64,
    pub errors: u64,
    pub avg_ms: f64,
    pub p50_ms: u64,
    pub p95_ms: u64,
    pub max_ms: u64,
    pub req_bytes: u64,
    pub resp_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    pub ts: String,
    pub uptime_ms: u64,
    pub file_logging_enabled: bool,
    pub active_windows: usize,
    pub http_requests_total: u64,
    pub http_errors_total: u64,
    pub http_active_requests: usize,
    pub ipc_calls_total: u64,
    pub peak_request_body_bytes: u64,
    pub slow_requests_total: u64,
    pub memory: ProcessMemorySnapshot,
    pub caches: CacheMetrics,
    pub routes: BTreeMap<String, RouteLatencySummary>,
    pub event_count: usize,
    pub event_capacity: usize,
    pub recent_events: Vec<TelemetryEvent>,
}

pub struct Telemetry {
    started_at: Instant,
    file_logging_enabled: AtomicBool,
    pub active_windows: AtomicUsize,
    pub http_requests_total: AtomicU64,
    pub http_errors_total: AtomicU64,
    pub http_active_requests: AtomicUsize,
    pub ipc_calls_total: AtomicU64,
    pub peak_request_body_bytes: AtomicU64,
    pub slow_requests_total: AtomicU64,
    pub flusher_wakeups: AtomicU64,
    pub ypimg_cache_evictions: AtomicU64,
    routes: Mutex<BTreeMap<String, RouteHistogram>>,
    events: Mutex<VecDeque<TelemetryEvent>>,
}

impl Default for Telemetry {
    fn default() -> Self {
        Self::new()
    }
}

impl Telemetry {
    pub fn new() -> Self {
        let env_enabled = matches!(
            std::env::var("YPMBOK_TELEMETRY").as_deref(),
            Ok("1") | Ok("true") | Ok("TRUE") | Ok("on") | Ok("ON")
        );
        Self {
            started_at: Instant::now(),
            file_logging_enabled: AtomicBool::new(env_enabled),
            active_windows: AtomicUsize::new(0),
            http_requests_total: AtomicU64::new(0),
            http_errors_total: AtomicU64::new(0),
            http_active_requests: AtomicUsize::new(0),
            ipc_calls_total: AtomicU64::new(0),
            peak_request_body_bytes: AtomicU64::new(0),
            slow_requests_total: AtomicU64::new(0),
            flusher_wakeups: AtomicU64::new(0),
            ypimg_cache_evictions: AtomicU64::new(0),
            routes: Mutex::new(BTreeMap::new()),
            events: Mutex::new(VecDeque::with_capacity(MAX_EVENTS)),
        }
    }

    pub fn is_file_logging_enabled(&self) -> bool {
        self.file_logging_enabled.load(Ordering::Relaxed)
    }

    pub fn set_file_logging_enabled(&self, enabled: bool) {
        self.file_logging_enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn uptime_ms(&self) -> u64 {
        self.started_at.elapsed().as_millis() as u64
    }

    pub fn record_ipc_call(&self, name: &str) {
        self.ipc_calls_total.fetch_add(1, Ordering::Relaxed);
        self.record_event("ipc", name.to_string(), None);
    }

    pub fn update_peak_body_bytes(&self, bytes: u64) {
        let mut current = self.peak_request_body_bytes.load(Ordering::Relaxed);
        while bytes > current {
            match self.peak_request_body_bytes.compare_exchange_weak(
                current,
                bytes,
                Ordering::Relaxed,
                Ordering::Relaxed,
            ) {
                Ok(_) => break,
                Err(actual) => current = actual,
            }
        }
    }

    pub fn slow_threshold_ms(route_label: &str) -> u64 {
        if route_label.contains("/api/analyze-pdf") {
            2_000
        } else if route_label.contains("/api/ypimg/file") {
            100
        } else if route_label.contains("/save")
            || route_label.contains("/api/last-mindmap")
            || route_label.contains("/api/ypimg")
        {
            500
        } else {
            200
        }
    }

    pub fn record_http_request(
        &self,
        method: &str,
        route_label: &str,
        status: u16,
        duration_ms: u64,
        req_bytes: u64,
        resp_bytes: u64,
    ) {
        let is_error = status >= 400;
        self.http_requests_total.fetch_add(1, Ordering::Relaxed);
        if is_error {
            self.http_errors_total.fetch_add(1, Ordering::Relaxed);
        }
        self.update_peak_body_bytes(req_bytes);

        let key = format!("{method} {route_label}");
        if let Ok(mut guard) = self.routes.lock() {
            // Defensive cardinality guard: never let unexpected route labels grow unboundedly.
            if !guard.contains_key(&key) && guard.len() >= 128 {
                let entry = guard.entry(format!("{method} <other>")).or_default();
                entry.record(duration_ms, is_error, req_bytes, resp_bytes);
            } else {
                let entry = guard.entry(key.clone()).or_default();
                entry.record(duration_ms, is_error, req_bytes, resp_bytes);
            }
        }

        let threshold = Self::slow_threshold_ms(route_label);
        if duration_ms > threshold {
            self.slow_requests_total.fetch_add(1, Ordering::Relaxed);
            self.record_event(
                "slow_http",
                format!("{key} status={status} req={req_bytes}B resp={resp_bytes}B"),
                Some(duration_ms),
            );
        }
    }

    pub fn record_event(&self, kind: &str, detail: String, duration_ms: Option<u64>) {
        let mem = sample_process_memory();
        let ev = TelemetryEvent {
            ts: Utc::now().to_rfc3339(),
            kind: kind.to_string(),
            detail,
            duration_ms,
            private_mb: bytes_to_mb(mem.private_usage_bytes),
            rss_mb: bytes_to_mb(mem.working_set_bytes),
        };
        if let Ok(mut guard) = self.events.lock() {
            if guard.len() >= MAX_EVENTS {
                guard.pop_front();
            }
            guard.push_back(ev);
        }
    }

    pub fn build_snapshot(&self, caches: CacheMetrics, recent_limit: usize) -> TelemetrySnapshot {
        let routes_summary = self
            .routes
            .lock()
            .map(|guard| {
                guard
                    .iter()
                    .map(|(k, v)| (k.clone(), v.to_summary()))
                    .collect::<BTreeMap<_, _>>()
            })
            .unwrap_or_default();

        let (event_count, recent_events) = self
            .events
            .lock()
            .map(|guard| {
                let total = guard.len();
                let take_n = recent_limit.min(MAX_EVENTS).min(total);
                let items = guard.iter().rev().take(take_n).cloned().collect::<Vec<_>>();
                (total, items)
            })
            .unwrap_or_else(|_| (0, Vec::new()));

        TelemetrySnapshot {
            ts: Utc::now().to_rfc3339(),
            uptime_ms: self.uptime_ms(),
            file_logging_enabled: self.is_file_logging_enabled(),
            active_windows: self.active_windows.load(Ordering::Relaxed),
            http_requests_total: self.http_requests_total.load(Ordering::Relaxed),
            http_errors_total: self.http_errors_total.load(Ordering::Relaxed),
            http_active_requests: self.http_active_requests.load(Ordering::Relaxed),
            ipc_calls_total: self.ipc_calls_total.load(Ordering::Relaxed),
            peak_request_body_bytes: self.peak_request_body_bytes.load(Ordering::Relaxed),
            slow_requests_total: self.slow_requests_total.load(Ordering::Relaxed),
            memory: sample_process_memory(),
            caches,
            routes: routes_summary,
            event_count,
            event_capacity: MAX_EVENTS,
            recent_events,
        }
    }

    /// Manually writes/appends a telemetry snapshot JSON line to `<data_dir>/logs/ypmbok_telemetry.jsonl`,
    /// rotating strictly within `MAX_LOG_FILE_BYTES x MAX_LOG_FILES` (15 MB total cap).
    pub fn write_rotating_snapshot(
        &self,
        data_dir: &Path,
        caches: CacheMetrics,
    ) -> Result<PathBuf, String> {
        let snap = self.build_snapshot(caches, 64);
        let logs_dir = data_dir.join("logs");
        fs::create_dir_all(&logs_dir)
            .map_err(|e| format!("Failed to create logs directory: {e}"))?;
        let log_path = logs_dir.join("ypmbok_telemetry.jsonl");
        let line = serde_json::to_string(&snap)
            .map_err(|e| format!("Failed to serialize telemetry snapshot: {e}"))?;
        append_rotating_line(&log_path, &line, MAX_LOG_FILE_BYTES, MAX_LOG_FILES)?;
        Ok(log_path)
    }
}

fn bytes_to_mb(bytes: u64) -> f64 {
    ((bytes as f64) / (1024.0 * 1024.0) * 100.0).round() / 100.0
}

/// Appends one JSONL line while rotating `file.jsonl` -> `file.jsonl.1` -> `file.jsonl.2`.
pub fn append_rotating_line(
    path: &Path,
    line: &str,
    max_file_bytes: u64,
    max_files: usize,
) -> Result<(), String> {
    let incoming_len = (line.len() + 1) as u64;
    let existing_len = fs::metadata(path).map(|m| m.len()).unwrap_or(0);

    if existing_len > 0 && existing_len.saturating_add(incoming_len) > max_file_bytes {
        rotate_files(path, max_files);
    }

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| format!("Failed to open telemetry log file: {e}"))?;
    writeln!(file, "{line}").map_err(|e| format!("Failed to write telemetry log line: {e}"))?;
    Ok(())
}

fn rotate_files(base: &Path, max_files: usize) {
    let max_idx = max_files.saturating_sub(1);
    if max_idx == 0 {
        let _ = fs::remove_file(base);
        return;
    }
    let oldest = PathBuf::from(format!("{}.{}", base.display(), max_idx));
    if oldest.exists() {
        let _ = fs::remove_file(&oldest);
    }
    for i in (1..max_idx).rev() {
        let from = PathBuf::from(format!("{}.{}", base.display(), i));
        let to = PathBuf::from(format!("{}.{}", base.display(), i + 1));
        if from.exists() {
            let _ = fs::rename(&from, &to);
        }
    }
    let first_backup = PathBuf::from(format!("{}.1", base.display()));
    if base.exists() {
        let _ = fs::rename(base, first_backup);
    }
}

#[cfg(target_os = "windows")]
pub fn sample_process_memory() -> ProcessMemorySnapshot {
    #[repr(C)]
    #[allow(non_snake_case)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn K32GetProcessMemoryInfo(
            process: isize,
            ppsmem_counters: *mut ProcessMemoryCountersEx,
            cb: u32,
        ) -> i32;
        fn GetProcessHandleCount(h_process: isize, pdw_handle_count: *mut u32) -> i32;
    }

    unsafe {
        let handle = GetCurrentProcess();
        let mut counters = std::mem::zeroed::<ProcessMemoryCountersEx>();
        counters.cb = std::mem::size_of::<ProcessMemoryCountersEx>() as u32;
        let ok = K32GetProcessMemoryInfo(handle, &mut counters, counters.cb);

        let mut handle_count: u32 = 0;
        let _ = GetProcessHandleCount(handle, &mut handle_count);

        if ok != 0 {
            ProcessMemorySnapshot {
                working_set_bytes: counters.working_set_size as u64,
                private_usage_bytes: counters.private_usage as u64,
                peak_working_set_bytes: counters.peak_working_set_size as u64,
                handle_count,
            }
        } else {
            ProcessMemorySnapshot {
                working_set_bytes: 0,
                private_usage_bytes: 0,
                peak_working_set_bytes: 0,
                handle_count,
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn sample_process_memory() -> ProcessMemorySnapshot {
    ProcessMemorySnapshot {
        working_set_bytes: 0,
        private_usage_bytes: 0,
        peak_working_set_bytes: 0,
        handle_count: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_caches() -> CacheMetrics {
        CacheMetrics {
            ypimg_index_entries: 0,
            ypimg_cache_entries: 0,
            ypimg_cache_bytes: 0,
            ypimg_cache_limit_bytes: 16 * 1024 * 1024,
            ypimg_cache_evictions: 0,
            mindmap_mem_bytes: 0,
            mindmap_dirty: false,
            flusher_wakeups: 0,
        }
    }

    #[test]
    fn ring_buffer_stays_bounded_at_max_events() {
        let t = Telemetry::new();
        for i in 0..(MAX_EVENTS * 4) {
            t.record_event("test", format!("event-{i}"), Some(i as u64));
        }
        let snap = t.build_snapshot(dummy_caches(), MAX_EVENTS);
        assert_eq!(snap.event_count, MAX_EVENTS);
        assert_eq!(snap.recent_events.len(), MAX_EVENTS);
        assert_eq!(
            snap.recent_events[0].detail,
            format!("event-{}", MAX_EVENTS * 4 - 1)
        );
    }

    #[test]
    fn latency_histogram_computes_percentiles_and_bounds_cardinality() {
        let t = Telemetry::new();
        for ms in [2, 3, 4, 15, 18, 45, 90, 220, 800, 1500] {
            t.record_http_request("GET", "/api/status", 200, ms, 0, 100);
        }
        let snap = t.build_snapshot(dummy_caches(), 10);
        let stats = snap.routes.get("GET /api/status").unwrap();
        assert_eq!(stats.count, 10);
        assert_eq!(stats.max_ms, 1500);
        assert!(stats.p50_ms <= 50);
        assert!(stats.p95_ms >= 800);

        for i in 0..200 {
            t.record_http_request("GET", &format!("/dyn/{i}"), 200, 1, 0, 1);
        }
        let snap2 = t.build_snapshot(dummy_caches(), 10);
        assert!(snap2.routes.len() <= 129);
    }

    #[test]
    fn rotating_log_enforces_max_files_and_size() {
        let dir = std::env::temp_dir().join(format!(
            "ypmbok_telemetry_rot_{}_{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("test.jsonl");
        let payload = "x".repeat(80);
        for _ in 0..20 {
            append_rotating_line(&path, &payload, 200, 3).unwrap();
        }
        assert!(path.exists());
        assert!(PathBuf::from(format!("{}.1", path.display())).exists());
        assert!(PathBuf::from(format!("{}.2", path.display())).exists());
        assert!(!PathBuf::from(format!("{}.3", path.display())).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_memory_probe_returns_nonzero_values() {
        let mem = sample_process_memory();
        assert!(mem.working_set_bytes > 0);
        assert!(mem.private_usage_bytes > 0);
    }
}
