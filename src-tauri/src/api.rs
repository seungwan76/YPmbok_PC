use axum::{
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, MatchedPath, Path as AxumPath, Query, Request, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Local;
use percent_encoding::percent_decode_str;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;
use tokio_util::io::ReaderStream;
use tower_http::cors::{Any, CorsLayer};

use crate::folder_browser::{content_type_for_workspace_file, resolve_allowed_file};
use crate::gemini;
use crate::state::{write_file_atomic_async, AppState};

// Route-specific body limits (replaces YPmind's blanket 300 MB limit).
const LIMIT_CONTROL_BYTES: usize = 1 * 1024 * 1024; // 1 MB
const LIMIT_DATA_BYTES: usize = 50 * 1024 * 1024; // 50 MB
const LIMIT_PDF_BYTES: usize = 120 * 1024 * 1024; // 120 MB

/// Embedded default JSON fallbacks (used only when the file does not exist in DATA_DIR).
fn get_embedded_default_json(filename: &str) -> Option<&'static [u8]> {
    match filename {
        "index.json" => Some(include_bytes!("../../index.json")),
        _ => None,
    }
}

fn attach_no_cache_headers(resp: &mut Response) {
    let headers = resp.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache, no-store, must-revalidate"),
    );
    headers.insert(header::PRAGMA, HeaderValue::from_static("no-cache"));
    headers.insert(header::EXPIRES, HeaderValue::from_static("0"));
}

fn json_no_cache_bytes(status: StatusCode, bytes: Vec<u8>) -> Response {
    let mut resp = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json; charset=utf-8")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    attach_no_cache_headers(&mut resp);
    resp
}

fn json_no_cache_value(status: StatusCode, value: Value) -> Response {
    let mut resp = (status, Json(value)).into_response();
    attach_no_cache_headers(&mut resp);
    resp
}

/// Telemetry middleware recording latency histogram, status, and body bytes per normalized route.
async fn telemetry_middleware(
    State(state): State<Arc<AppState>>,
    req: Request,
    next: Next,
) -> Response {
    let method = req.method().as_str().to_string();
    let route_label = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| "<unmatched>".to_string());
    let req_bytes = req
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    state
        .telemetry
        .http_active_requests
        .fetch_add(1, Ordering::Relaxed);
    let started = Instant::now();
    let resp = next.run(req).await;
    let elapsed_ms = started.elapsed().as_millis() as u64;
    state
        .telemetry
        .http_active_requests
        .fetch_sub(1, Ordering::Relaxed);

    let status = resp.status().as_u16();
    let resp_bytes = resp
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    state.telemetry.record_http_request(
        &method,
        &route_label,
        status,
        elapsed_ms,
        req_bytes,
        resp_bytes,
    );

    resp
}

/// Validates and joins a user-requested relative path under `root`, blocking path traversal.
fn safe_resolve_relative_path(root: &Path, raw_rel: &str) -> Option<PathBuf> {
    let decoded = percent_decode_str(raw_rel).decode_utf8().ok()?;
    let trimmed = decoded.trim_start_matches('/');
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.contains('\\') || trimmed.contains(':')
    {
        return None;
    }

    let mut clean_rel = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(seg) => clean_rel.push(seg),
            Component::CurDir => continue,
            _ => return None,
        }
    }

    if clean_rel.as_os_str().is_empty() {
        return None;
    }

    Some(root.join(clean_rel))
}

/// Atomic JSON save helper with blocking offload for large payloads.
async fn save_json_file<F>(
    state: Arc<AppState>,
    filename: &'static str,
    payload: Value,
    validator: F,
) -> Response
where
    F: FnOnce(&Value) -> Option<String>,
{
    if let Some(err_msg) = validator(&payload) {
        return json_no_cache_value(
            StatusCode::BAD_REQUEST,
            json!({ "ok": false, "error": err_msg }),
        );
    }

    let json_bytes = match tokio::task::spawn_blocking(move || serde_json::to_vec_pretty(&payload))
        .await
    {
        Ok(Ok(b)) => b,
        Ok(Err(err)) => {
            return json_no_cache_value(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "ok": false, "error": err.to_string() }),
            );
        }
        Err(err) => {
            return json_no_cache_value(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "ok": false, "error": err.to_string() }),
            );
        }
    };

    let size = json_bytes.len();
    let target_file = state.get_data_dir().join(filename);
    if let Err(err) = write_file_atomic_async(&target_file, json_bytes).await {
        return json_no_cache_value(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "ok": false, "error": err.to_string() }),
        );
    }

    let now = Local::now().format("%H:%M:%S");
    println!("[{now}] {filename} saved ({size} bytes) -> {}", target_file.display());

    json_no_cache_value(StatusCode::OK, json!({ "ok": true }))
}

// ---------------------------------------------------------------------------
// Validators (PMBOK parity — Weekly Scrum removed)
// ---------------------------------------------------------------------------

fn validate_none(_d: &Value) -> Option<String> {
    None
}

fn validate_members(d: &Value) -> Option<String> {
    if !d.is_object() || d.get("members").is_none_or(Value::is_null) {
        Some("Invalid data: members field required".to_string())
    } else {
        None
    }
}

fn validate_array(label: &str, d: &Value) -> Option<String> {
    if !d.is_array() {
        Some(format!("Invalid data: Array required for {label}"))
    } else {
        None
    }
}

fn validate_groups_and_items(d: &Value) -> Option<String> {
    if !d.is_object()
        || d.get("groups").is_none_or(Value::is_null)
        || d.get("items").is_none_or(Value::is_null)
    {
        Some("Invalid data: groups and items fields required".to_string())
    } else {
        None
    }
}

fn validate_field(field: &str, d: &Value) -> Option<String> {
    if !d.is_object() || d.get(field).is_none_or(Value::is_null) {
        Some(format!("Invalid data: {field} field required"))
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Status & Telemetry handlers
// ---------------------------------------------------------------------------

async fn api_status(State(state): State<Arc<AppState>>) -> Response {
    let current_data_dir = state.get_data_dir();
    let current_data_file = current_data_dir.join("index.json");
    let exists = current_data_file.exists();

    json_no_cache_value(
        StatusCode::OK,
        json!({
            "ok": true,
            "dataDir": current_data_dir.to_string_lossy(),
            "dataFile": current_data_file.to_string_lossy(),
            "dataFileExists": exists,
            "runtime": "rust-tauri-v2-ypmbok"
        }),
    )
}

#[derive(Deserialize)]
struct TelemetryQuery {
    recent: Option<usize>,
}

async fn get_telemetry_snapshot(
    State(state): State<Arc<AppState>>,
    Query(query): Query<TelemetryQuery>,
) -> Response {
    let recent_limit = query.recent.unwrap_or(32).min(256);
    let snap = state
        .telemetry
        .build_snapshot(state.cache_metrics(), recent_limit);
    json_no_cache_value(StatusCode::OK, serde_json::to_value(snap).unwrap_or_default())
}

async fn post_telemetry_export(State(state): State<Arc<AppState>>) -> Response {
    let data_dir = state.get_data_dir();
    let caches = state.cache_metrics();
    match state.telemetry.write_rotating_snapshot(&data_dir, caches) {
        Ok(path) => json_no_cache_value(
            StatusCode::OK,
            json!({
                "ok": true,
                "path": path.to_string_lossy(),
            }),
        ),
        Err(err) => json_no_cache_value(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "ok": false, "error": err }),
        ),
    }
}

// ---------------------------------------------------------------------------
// PMBOK handlers (Weekly Scrum removed per REQ-02)
// ---------------------------------------------------------------------------

async fn save_calendar(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_calendar.json", d, validate_members).await
}

async fn save_calendar_sticky(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "calender_sticky.json", d, validate_none).await
}

async fn save_flow(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_flow.json", d, validate_members).await
}

async fn save_flow2(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_flow2.json", d, validate_members).await
}

async fn save_gantt(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default.json", d, |v| validate_array("Gantt", v)).await
}

async fn save_gantt_simple(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_gantt_simple.json", d, |v| {
        validate_field("tasks", v)
    })
    .await
}

async fn save_glist(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_glist.json", d, validate_groups_and_items).await
}

async fn save_list(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_list.json", d, validate_groups_and_items).await
}

async fn save_memo(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_memo.json", d, |v| validate_field("groups", v)).await
}

async fn save_vv(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_vv.json", d, |v| {
        validate_field("moduleData", v)
    })
    .await
}

async fn save_index(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "index.json", d, |v| validate_array("index", v)).await
}

async fn save_wcalendar(State(s): State<Arc<AppState>>, Json(d): Json<Value>) -> Response {
    save_json_file(s, "default_wcalendar.json", d, validate_none).await
}

/// Serves `*.json` files from `DATA_DIR` first, falling back to embedded defaults.
async fn get_json_fallback(
    State(state): State<Arc<AppState>>,
    AxumPath(raw_path): AxumPath<String>,
) -> Response {
    let decoded = match percent_decode_str(&raw_path).decode_utf8() {
        Ok(s) => s.into_owned(),
        Err(_) => return StatusCode::BAD_REQUEST.into_response(),
    };

    if !decoded.ends_with(".json") {
        let mut resp = StatusCode::NOT_FOUND.into_response();
        attach_no_cache_headers(&mut resp);
        return resp;
    }

    let data_dir = state.get_data_dir();
    let Some(candidate) = safe_resolve_relative_path(&data_dir, &raw_path) else {
        let mut resp = StatusCode::FORBIDDEN.into_response();
        attach_no_cache_headers(&mut resp);
        return resp;
    };

    if candidate.is_file() {
        match tokio::fs::read(&candidate).await {
            Ok(bytes) => return json_no_cache_bytes(StatusCode::OK, bytes),
            Err(err) => {
                return json_no_cache_value(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({ "ok": false, "error": err.to_string() }),
                );
            }
        }
    }

    let normalized = decoded.trim_start_matches('/');
    if !normalized.contains('/') {
        if let Some(embedded) = get_embedded_default_json(normalized) {
            return json_no_cache_bytes(StatusCode::OK, embedded.to_vec());
        }
    }

    let mut resp = StatusCode::NOT_FOUND.into_response();
    attach_no_cache_headers(&mut resp);
    resp
}

// ---------------------------------------------------------------------------
// YPmind handlers
// ---------------------------------------------------------------------------

async fn get_api_key_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let key = state.get_api_key();
    Json(json!({
        "success": true,
        "hasApiKey": !key.is_empty(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PostApiKeyBody {
    api_key: Option<String>,
}

async fn post_api_key(
    State(state): State<Arc<AppState>>,
    Json(body): Json<PostApiKeyBody>,
) -> Response {
    let raw_key = body
        .api_key
        .unwrap_or_default()
        .trim()
        .trim_matches(|c| c == '"' || c == '\'')
        .to_string();

    if raw_key.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": "API Key를 입력해주세요." })),
        )
            .into_response();
    }

    if let Some(err) = gemini::validate_api_key(&state.http_client, &raw_key).await {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response();
    }

    if let Err(e) = state.set_api_key(&raw_key) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response();
    }

    Json(json!({ "ok": true, "hasApiKey": true })).into_response()
}

async fn get_ypimg(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let store = state.read_images_from_dir();
    Json(json!({
        "success": true,
        "ypimgDir": state.ypimg_dir().to_string_lossy(),
        "imageStore": store,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PostYpimgBody {
    token: Option<String>,
    data_url: Option<String>,
    image_store: Option<HashMap<String, String>>,
}

async fn post_ypimg(
    State(state): State<Arc<AppState>>,
    Json(body): Json<PostYpimgBody>,
) -> impl IntoResponse {
    let mut saved_count = 0usize;
    if let (Some(token), Some(data_url)) = (body.token, body.data_url) {
        if state.save_single_image(&token, &data_url) {
            saved_count += 1;
        }
    }
    if let Some(store) = body.image_store {
        saved_count += state.save_image_store(&store);
    }

    Json(json!({
        "success": true,
        "savedCount": saved_count,
        "ypimgDir": state.ypimg_dir().to_string_lossy(),
    }))
}

async fn get_ypimg_file(
    State(state): State<Arc<AppState>>,
    AxumPath(image_id): AxumPath<String>,
) -> Response {
    let Some((file_path, mime)) = state.find_ypimg_file_by_id(&image_id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Image not found in ypimg folder" })),
        )
            .into_response();
    };

    match tokio::fs::read(&file_path).await {
        Ok(bytes) => {
            let len = bytes.len().to_string();
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, mime),
                    (header::CONTENT_LENGTH, len),
                    (
                        header::CACHE_CONTROL,
                        "public, max-age=31536000, immutable".to_string(),
                    ),
                ],
                bytes,
            )
                .into_response()
        }
        Err(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Failed to read image file" })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct LastMindmapQuery {
    lite: Option<String>,
    flush: Option<String>,
}

async fn get_last_mindmap(
    State(state): State<Arc<AppState>>,
    Query(query): Query<LastMindmapQuery>,
) -> impl IntoResponse {
    let is_lite = matches!(query.lite.as_deref(), Some("1") | Some("true"));
    if let Some((markdown, document_title, image_store)) = state.read_persisted_mindmap(!is_lite) {
        let mut payload = json!({
            "success": true,
            "hasData": true,
            "markdown": markdown,
            "documentTitle": document_title,
        });
        if let Some(store) = image_store {
            payload["imageStore"] = json!(store);
        }
        return Json(payload);
    }

    let mut payload = json!({
        "success": true,
        "hasData": false,
        "markdown": "",
        "documentTitle": "",
    });
    if !is_lite {
        payload["imageStore"] = json!(state.read_images_from_dir());
    }
    Json(payload)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PostLastMindmapBody {
    markdown: Option<String>,
    document_title: Option<String>,
    image_store: Option<HashMap<String, String>>,
    flush: Option<bool>,
}

async fn post_last_mindmap(
    State(state): State<Arc<AppState>>,
    Query(query): Query<LastMindmapQuery>,
    body_bytes: Bytes,
) -> Response {
    let parsed: PostLastMindmapBody = match serde_json::from_slice(&body_bytes) {
        Ok(v) => v,
        Err(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "success": false, "error": "Invalid JSON body" })),
            )
                .into_response();
        }
    };

    let Some(markdown) = parsed.markdown else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "success": false, "error": "Markdown string is required" })),
        )
            .into_response();
    };

    if let Some(store) = parsed.image_store {
        state.save_image_store(&store);
    }

    let immediate_flush = parsed.flush.unwrap_or(false)
        || matches!(query.flush.as_deref(), Some("1") | Some("true"));

    let doc_title = parsed
        .document_title
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "마인드맵".to_string());

    state
        .update_persisted_mindmap(markdown, doc_title, immediate_flush)
        .await;

    Json(json!({
        "success": true,
        "flushed": immediate_flush || state.persist_debounce_ms == 0,
    }))
    .into_response()
}

async fn post_flush_mindmap(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    state.flush_mindmap_async().await;
    Json(json!({ "success": true }))
}

async fn get_default_md(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    if let Some((markdown, document_title, _)) = state.read_persisted_mindmap(false) {
        return Json(json!({
            "success": true,
            "fileName": document_title,
            "markdown": markdown,
        }));
    }
    Json(json!({
        "success": true,
        "fileName": "",
        "markdown": "",
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnalyzePdfQuery {
    file_name: Option<String>,
    custom_prompt: Option<String>,
}

fn decode_header_value(headers: &HeaderMap, name: &str) -> Option<String> {
    let raw = headers.get(name)?.to_str().ok()?;
    let decoded = percent_encoding::percent_decode_str(raw)
        .decode_utf8()
        .map(|cow| cow.into_owned())
        .unwrap_or_else(|_| raw.to_string());
    Some(decoded)
}

async fn post_analyze_pdf(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(query): Query<AnalyzePdfQuery>,
    body_bytes: Bytes,
) -> Response {
    let content_type = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut pdf_bytes: Bytes;
    let mut file_name = "문서 마인드맵".to_string();
    let mut custom_prompt = String::new();

    if content_type.contains("application/json") {
        pdf_bytes = Bytes::new();
        if let Ok(val) = serde_json::from_slice::<Value>(&body_bytes) {
            if let Some(b64_raw) = val.get("pdfBase64").and_then(|v| v.as_str()) {
                let clean = b64_raw
                    .strip_prefix("data:application/pdf;base64,")
                    .unwrap_or(b64_raw);
                if let Ok(decoded) = BASE64.decode(clean) {
                    pdf_bytes = Bytes::from(decoded);
                }
            }
            if let Some(fn_str) = val.get("fileName").and_then(|v| v.as_str()) {
                if !fn_str.is_empty() {
                    file_name = fn_str.to_string();
                }
            }
            if let Some(cp_str) = val.get("customPrompt").and_then(|v| v.as_str()) {
                custom_prompt = cp_str.to_string();
            }
        }
    } else {
        // Zero-copy Bytes transfer (L2 fix)
        pdf_bytes = body_bytes;
        if let Some(h) = decode_header_value(&headers, "x-file-name") {
            if !h.is_empty() {
                file_name = h;
            }
        } else if let Some(q) = query.file_name {
            if !q.is_empty() {
                file_name = q;
            }
        }
        if let Some(h) = decode_header_value(&headers, "x-custom-prompt") {
            custom_prompt = h;
        } else if let Some(q) = query.custom_prompt {
            custom_prompt = q;
        }
    }

    if pdf_bytes.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "success": false, "error": "유효한 PDF 파일 데이터가 필요합니다." })),
        )
            .into_response();
    }

    let api_key = state.get_api_key();
    if api_key.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "success": false,
                "code": "MISSING_API_KEY",
                "error": "GEMINI_API_KEY가 설정되어 있지 않습니다. API Key를 입력한 후 다시 시도해주세요.",
            })),
        )
            .into_response();
    }

    let pdf_len = pdf_bytes.len();
    state
        .telemetry
        .record_event("pdf_analyze_start", format!("{file_name} ({pdf_len}B)"), None);
    let started = Instant::now();

    let result = gemini::analyze_pdf_to_markdown(
        &state,
        &api_key,
        pdf_bytes,
        &file_name,
        &custom_prompt,
    )
    .await;

    let elapsed_ms = started.elapsed().as_millis() as u64;
    state.telemetry.record_event(
        "pdf_analyze_end",
        format!(
            "{file_name} ok={} ({pdf_len}B)",
            result.is_ok()
        ),
        Some(elapsed_ms),
    );

    match result {
        Ok(cleaned_markdown) => {
            state
                .update_persisted_mindmap(cleaned_markdown.clone(), file_name.clone(), true)
                .await;
            Json(json!({
                "success": true,
                "fileName": file_name,
                "markdown": cleaned_markdown,
            }))
            .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({
                "success": false,
                "error": gemini::format_gemini_error_message(&err),
            })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExpandNodeBody {
    node_text: Option<String>,
    parent_context: Option<String>,
    document_topic: Option<String>,
}

async fn post_expand_node(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ExpandNodeBody>,
) -> Response {
    let Some(node_text) = body.node_text.filter(|s| !s.trim().is_empty()) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "Node text is required" })),
        )
            .into_response();
    };

    let parent_context = body.parent_context.unwrap_or_default();
    let document_topic = body.document_topic.unwrap_or_default();

    match gemini::expand_node_ideas(&state, &node_text, &parent_context, &document_topic).await {
        Ok(suggestions) => Json(json!({ "suggestions": suggestions })).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": gemini::format_gemini_error_message(&err) })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
struct WorkspaceFileQuery {
    path: String,
}

/// Streams a supported file (.md, .json, .pdf, .xlsx) directly from disk using a bounded
/// 64KB ReaderStream so even 300MB PDFs never spike Rust heap memory.
async fn get_workspace_file(
    State(state): State<Arc<AppState>>,
    Query(query): Query<WorkspaceFileQuery>,
) -> Response {
    let requested = PathBuf::from(query.path.trim());
    let allowed = state.get_allowed_folders();
    let resolved = match resolve_allowed_file(&requested, &allowed) {
        Ok(p) => p,
        Err(err) => {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "success": false, "error": err })),
            )
                .into_response();
        }
    };

    let file = match tokio::fs::File::open(&resolved).await {
        Ok(f) => f,
        Err(_) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "success": false, "error": "파일을 열 수 없습니다." })),
            )
                .into_response();
        }
    };

    let content_type = content_type_for_workspace_file(&resolved);
    let file_len = file.metadata().await.map(|m| m.len()).ok();
    let stream = ReaderStream::with_capacity(file, 64 * 1024);
    let body = Body::from_stream(stream);

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "no-store");
    if let Some(len) = file_len {
        builder = builder.header(header::CONTENT_LENGTH, len.to_string());
    }
    builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub fn build_router(state: Arc<AppState>) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::OPTIONS])
        .allow_headers(Any);

    // 1 MB group: lightweight control & metadata routes
    let control_routes = Router::new()
        .route("/api/status", get(api_status))
        .route("/api/telemetry/snapshot", get(get_telemetry_snapshot))
        .route("/api/telemetry/export", post(post_telemetry_export))
        .route("/api/api-key-status", get(get_api_key_status))
        .route("/api/api-key", post(post_api_key))
        .route("/api/flush-mindmap", post(post_flush_mindmap))
        .route("/api/default-md", get(get_default_md))
        .route("/api/sample-data", get(get_default_md))
        .route("/api/expand-node", post(post_expand_node))
        .route("/api/workspace-file", get(get_workspace_file))
        .route("/api/ypimg/file/{image_id}", get(get_ypimg_file))
        .layer(DefaultBodyLimit::max(LIMIT_CONTROL_BYTES));

    // 50 MB group: PMBOK JSON saves + YPmind mindmap/image uploads (Weekly Scrum removed)
    let data_routes = Router::new()
        .route("/save_calendar", post(save_calendar))
        .route("/api/save-calendar", put(save_calendar))
        .route("/save_calendar_sticky", post(save_calendar_sticky))
        .route("/api/save-calendar-sticky", put(save_calendar_sticky))
        .route("/api/save", put(save_flow))
        .route("/api/save-flow2", put(save_flow2))
        .route("/api/save-gantt", put(save_gantt))
        .route("/api/save-gantt-simple", put(save_gantt_simple))
        .route("/api/save-glist", put(save_glist))
        .route("/api/save-list", put(save_list))
        .route("/api/save-memo", put(save_memo))
        .route("/api/save-vv", put(save_vv))
        .route("/api/save-index", put(save_index))
        .route("/save_wcalendar", post(save_wcalendar))
        .route("/api/save-wcalendar", put(save_wcalendar))
        .route("/api/ypimg", get(get_ypimg).post(post_ypimg))
        .route("/api/last-mindmap", get(get_last_mindmap).post(post_last_mindmap))
        .layer(DefaultBodyLimit::max(LIMIT_DATA_BYTES));

    // 120 MB group: PDF analysis
    let pdf_routes = Router::new()
        .route("/api/analyze-pdf", post(post_analyze_pdf))
        .layer(DefaultBodyLimit::max(LIMIT_PDF_BYTES));

    Router::new()
        .merge(control_routes)
        .merge(data_routes)
        .merge(pdf_routes)
        .route("/{*path}", get(get_json_fallback))
        .layer(middleware::from_fn_with_state(
            Arc::clone(&state),
            telemetry_middleware,
        ))
        .layer(cors)
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::Request as HttpRequest;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn make_temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ypmbok_api_test_{name}_{}_{}",
            std::process::id(),
            chrono::Local::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn read_json_body(resp: Response) -> Value {
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        serde_json::from_slice(&bytes).unwrap()
    }

    #[tokio::test]
    async fn status_index_and_wscrum_removed() {
        let dir = make_temp_dir("status_wscrum");
        let state = AppState::new(dir.clone(), 0);
        let app = build_router(state);

        // Status
        let resp = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri("/api/status")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let status_body = read_json_body(resp).await;
        assert_eq!(status_body["runtime"], "rust-tauri-v2-ypmbok");

        // Embedded index.json is now a launcher order array with ypmind and NO wscrum
        let idx_resp = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri("/index.json")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(idx_resp.status(), StatusCode::OK);
        let idx = read_json_body(idx_resp).await;
        let arr = idx.as_array().expect("index.json must be array");
        assert_eq!(arr[0], "dashboard");
        assert_eq!(arr[2], "ypmind");
        assert_eq!(arr[3], "ypmd");
        assert!(!arr.iter().any(|v| v == "wscrum"));

        // /api/save-wscrum must be removed (404/405)
        let wscrum_resp = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .method(Method::PUT)
                    .uri("/api/save-wscrum")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!({"logs": []}).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(matches!(
            wscrum_resp.status(),
            StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED
        ));

        // Telemetry snapshot reports metrics
        let tel_resp = app
            .oneshot(
                HttpRequest::builder()
                    .uri("/api/telemetry/snapshot")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(tel_resp.status(), StatusCode::OK);
        let tel = read_json_body(tel_resp).await;
        assert!(tel["httpRequestsTotal"].as_u64().unwrap() >= 3);
        assert_eq!(tel["fileLoggingEnabled"], false);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn unified_pmbok_and_ypmind_persistence_and_security() {
        let dir = make_temp_dir("roundtrip");
        let state = AppState::new(dir.clone(), 0);
        let app = build_router(state);

        // Save Gantt array atomically
        let save_gantt = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .method(Method::PUT)
                    .uri("/api/save-gantt")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(json!([{"id": "t1"}]).to_string()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(save_gantt.status(), StatusCode::OK);

        // Save YPmind mindmap + image
        let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        let post_mm = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .method(Method::POST)
                    .uri("/api/last-mindmap?flush=1")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        json!({
                            "markdown": "# 통합 테스트\n## 1. 항목",
                            "documentTitle": "통합 문서",
                            "imageStore": { "ypimg://img_u1": tiny_png }
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(post_mm.status(), StatusCode::OK);

        // Fetch image file
        let img_resp = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri("/api/ypimg/file/img_u1")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(img_resp.status(), StatusCode::OK);
        assert_eq!(img_resp.headers().get(header::CONTENT_TYPE).unwrap(), "image/png");

        // Manual telemetry export writes rotating JSONL
        let exp_resp = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .method(Method::POST)
                    .uri("/api/telemetry/export")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(exp_resp.status(), StatusCode::OK);
        assert!(dir.join("logs").join("ypmbok_telemetry.jsonl").exists());

        // Path traversal blocked
        let trav = app
            .oneshot(
                HttpRequest::builder()
                    .uri("/..%2Fsecret.json")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(trav.status(), StatusCode::FORBIDDEN);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn soak_500_cycles_latency_and_memory_stability() {
        let dir = make_temp_dir("soak500");
        let state = AppState::new(dir.clone(), 0);
        let app = build_router(Arc::clone(&state));
        let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

        // Warmup 20 cycles
        for i in 0..20 {
            let _ = app
                .clone()
                .oneshot(
                    HttpRequest::builder()
                        .method(Method::POST)
                        .uri("/api/last-mindmap?flush=1")
                        .header(header::CONTENT_TYPE, "application/json")
                        .body(Body::from(
                            json!({
                                "markdown": format!("# Warmup {i}\n## Topic"),
                                "documentTitle": "Soak",
                                "imageStore": { format!("ypimg://soak_{i}"): tiny_png }
                            })
                            .to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
        }
        let baseline = state.telemetry.build_snapshot(state.cache_metrics(), 8);

        // 500 cycles: GET status + PUT save-gantt + GET default.json + GET ypimg/file + POST last-mindmap
        let cycles = 500usize;
        for i in 0..cycles {
            let r1 = app
                .clone()
                .oneshot(
                    HttpRequest::builder()
                        .method(Method::PUT)
                        .uri("/api/save-gantt")
                        .header(header::CONTENT_TYPE, "application/json")
                        .body(Body::from(json!([{ "id": format!("g-{i}"), "name": "Task" }]).to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(r1.status(), StatusCode::OK);

            let r2 = app
                .clone()
                .oneshot(
                    HttpRequest::builder()
                        .uri("/default.json")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(r2.status(), StatusCode::OK);

            let img_idx = i % 20;
            let r3 = app
                .clone()
                .oneshot(
                    HttpRequest::builder()
                        .uri(format!("/api/ypimg/file/soak_{img_idx}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(r3.status(), StatusCode::OK);

            let r4 = app
                .clone()
                .oneshot(
                    HttpRequest::builder()
                        .uri("/api/last-mindmap?lite=1")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(r4.status(), StatusCode::OK);
        }

        let after = state.telemetry.build_snapshot(state.cache_metrics(), 16);
        let private_delta_mb = (after.memory.private_usage_bytes as f64
            - baseline.memory.private_usage_bytes as f64)
            / (1024.0 * 1024.0);
        let handle_delta = after.memory.handle_count as i64 - baseline.memory.handle_count as i64;

        println!(
            "SOAK_REPORT: baseline_priv={:.2}MB after_priv={:.2}MB delta_priv={:+.2}MB handles_delta={:+} ypimg_cache={}B/{}B events={}/{}",
            baseline.memory.private_usage_bytes as f64 / (1024.0 * 1024.0),
            after.memory.private_usage_bytes as f64 / (1024.0 * 1024.0),
            private_delta_mb,
            handle_delta,
            after.caches.ypimg_cache_bytes,
            after.caches.ypimg_cache_limit_bytes,
            after.event_count,
            after.event_capacity
        );
        for (route, stats) in &after.routes {
            println!(
                "  ROUTE {}: count={} avg={:.2}ms p50={}ms p95={}ms max={}ms errors={}",
                route, stats.count, stats.avg_ms, stats.p50_ms, stats.p95_ms, stats.max_ms, stats.errors
            );
        }

        assert!(after.caches.ypimg_cache_bytes <= after.caches.ypimg_cache_limit_bytes);
        assert!(after.event_count <= after.event_capacity);
        assert!(
            private_delta_mb < 10.0,
            "unexpected private memory growth: {private_delta_mb:+.2} MB"
        );
        assert!(
            handle_delta < 20,
            "unexpected handle growth: {handle_delta:+}"
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
