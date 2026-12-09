//! Native download manager.
//!
//! WebView2 only reports a download as requested/finished, which is not enough
//! for a Chrome-style shelf. For http(s) URLs we cancel WebView2's own transfer
//! and run it here instead: probe the URL (size/type/danger), then stream it on
//! a background thread while emitting `neel:native-download` progress events so
//! the UI can show percent, speed, pause/resume, cancel, danger warnings and
//! "save as" support.

use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use url::Url;

use crate::commands::resolve_download_dir;
use crate::state::{
    now_millis, DownloadControl, DownloadDangerInfo, NativeDownloadEvent, PendingDownload,
    SharedBrowserState,
};
use crate::validation::{parse_web_url, sanitize_download_filename, unique_download_path};

pub const DOWNLOAD_EVENT: &str = "neel:native-download";

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
    (KHTML, like Gecko) Chrome/124.0 Safari/537.36 NeelBrowser/1.0";
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

static DOWNLOAD_COUNTER: AtomicU64 = AtomicU64::new(1);

fn next_download_id() -> String {
    format!(
        "native-dl-{}-{}",
        now_millis(),
        DOWNLOAD_COUNTER.fetch_add(1, Ordering::Relaxed)
    )
}

fn emit(app: &AppHandle, event: NativeDownloadEvent) {
    let _ = app.emit_to("main", DOWNLOAD_EVENT, event);
}

// ---------------------------------------------------------------------------
// Cookie forwarding
// ---------------------------------------------------------------------------

/// Build a `Cookie` header value from webview cookies. Returns None when the
/// list is empty so requests stay free of empty headers.
pub fn cookie_header_from(cookies: &[tauri::webview::Cookie<'static>]) -> Option<String> {
    let header = cookies
        .iter()
        .filter(|cookie| !cookie.name().is_empty())
        .map(|cookie| format!("{}={}", cookie.name(), cookie.value()))
        .collect::<Vec<_>>()
        .join("; ");
    if header.is_empty() {
        None
    } else {
        Some(header)
    }
}

/// Cookies the browser would send for `url`, read from the shared WebView2
/// profile jar so downloads from logged-in sessions keep working. Must be
/// called off the main thread (the dispatcher call blocks on the UI loop).
fn webview_cookie_header(
    app: &AppHandle,
    url: &Url,
    tab_label: Option<&str>,
) -> Option<String> {
    let webview = tab_label
        .and_then(|label| app.get_webview(label))
        .or_else(|| app.webviews().into_iter().next().map(|(_, webview)| webview))?;
    let cookies = webview.cookies_for_url(url.clone()).ok()?;
    cookie_header_from(&cookies)
}

// ---------------------------------------------------------------------------
// Downloaded-path persistence
// ---------------------------------------------------------------------------

const DOWNLOADED_PATHS_FILE: &str = "downloaded-paths.json";
const DOWNLOADED_PATHS_CAP: usize = 500;

fn downloaded_paths_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join(DOWNLOADED_PATHS_FILE))
}

/// Restore the allow-list of previously downloaded files so "Open file" keeps
/// working after a restart, including files saved outside the default folder.
pub fn load_downloaded_paths(app: &AppHandle) -> Vec<String> {
    let Some(path) = downloaded_paths_file(app) else {
        return Vec::new();
    };
    let Ok(text) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<String>>(&text).unwrap_or_default()
}

/// Persist the allow-list (private downloads are never recorded).
fn persist_downloaded_paths(app: &AppHandle, paths: &HashSet<String>) {
    let Some(file) = downloaded_paths_file(app) else {
        return;
    };
    let mut list: Vec<String> = paths.iter().cloned().collect();
    if list.len() > DOWNLOADED_PATHS_CAP {
        list.sort();
        list = list.split_off(list.len() - DOWNLOADED_PATHS_CAP);
    }
    if let Some(parent) = file.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string(&list) {
        let _ = std::fs::write(file, json);
    }
}

// ---------------------------------------------------------------------------
// Danger classification (kept in sync with server/downloadGuard.ts)
// ---------------------------------------------------------------------------

const DANGEROUS_EXTENSIONS: &[&str] = &[
    "exe", "msi", "msp", "msu", "bat", "cmd", "com", "scr", "pif", "cpl", "lnk", "vbs", "vbe",
    "js", "jse", "ws", "wsf", "hta", "jar", "apk", "dmg", "pkg", "deb", "rpm", "ps1", "psm1",
    "app", "action", "command",
];

const DANGEROUS_CONTENT_TYPES: &[&str] = &[
    "application/x-msdownload",
    "application/x-executable",
    "application/x-dosexec",
    "application/x-msi",
    "application/x-msdos-program",
    "application/bat",
    "application/x-bat",
    "application/x-bat-file",
    "application/cmd",
    "application/x-cmd",
    "application/x-sh",
    "application/x-shellscript",
    "text/javascript",
    "application/javascript",
    "application/x-javascript",
    "application/vnd.mozilla.xul+xml",
    "application/x-hta",
];

const WARNING_EXTENSIONS: &[&str] = &[
    "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "iso", "cab", "jar",
];

const WARNING_CONTENT_TYPES: &[&str] = &["application/zip", "application/x-zip-compressed"];

/// Lowercase extension of a file name, or an empty string.
pub fn file_extension(file_name: &str) -> String {
    let base = file_name.rsplit(['/', '\\']).next().unwrap_or("");
    match base.rfind('.') {
        Some(dot) if dot > 0 && dot + 1 < base.len() => base[dot + 1..].to_ascii_lowercase(),
        _ => String::new(),
    }
}

/// Classify a download as dangerous/warning, mirroring the web-mode guard.
pub fn assess_download_danger(
    file_name: &str,
    content_type: Option<&str>,
) -> Option<DownloadDangerInfo> {
    let ext = file_extension(file_name);
    if !ext.is_empty() && DANGEROUS_EXTENSIONS.contains(&ext.as_str()) {
        return Some(DownloadDangerInfo {
            level: "dangerous".to_string(),
            reason: format!(".{ext} files can run programs on your computer"),
        });
    }

    let mime = content_type
        .map(|value| {
            value
                .split(';')
                .next()
                .unwrap_or(value)
                .trim()
                .to_ascii_lowercase()
        })
        .unwrap_or_default();
    if !mime.is_empty() && DANGEROUS_CONTENT_TYPES.contains(&mime.as_str()) {
        return Some(DownloadDangerInfo {
            level: "dangerous".to_string(),
            reason: format!("{mime} responses can contain executable code"),
        });
    }

    if !ext.is_empty() && WARNING_EXTENSIONS.contains(&ext.as_str()) {
        return Some(DownloadDangerInfo {
            level: "warning".to_string(),
            reason: format!(".{ext} archives can contain harmful files"),
        });
    }
    if !mime.is_empty() && WARNING_CONTENT_TYPES.contains(&mime.as_str()) {
        return Some(DownloadDangerInfo {
            level: "warning".to_string(),
            reason: "archive files can contain harmful files".to_string(),
        });
    }
    None
}

// ---------------------------------------------------------------------------
// Probing
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadMeta {
    pub file_name: String,
    pub content_type: String,
    pub total_bytes: Option<u64>,
    pub final_url: String,
    pub danger: Option<DownloadDangerInfo>,
}

fn parse_content_range_total(header: Option<&str>) -> Option<u64> {
    let value = header?;
    let total = value.rsplit('/').next()?.trim();
    if total.is_empty() || total == "*" {
        None
    } else {
        total.parse::<u64>().ok()
    }
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                out.push(high * 16 + low);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Extract a filename from a `Content-Disposition` header (RFC 6266/5987).
pub fn filename_from_content_disposition(header: &str) -> Option<String> {
    for part in header.split(';') {
        let part = part.trim();
        if let Some(value) = part.strip_prefix("filename*=") {
            let value = value.trim().trim_matches('"');
            let encoded = match value.find("''") {
                Some(index) => &value[index + 2..],
                None => value,
            };
            let decoded = percent_decode(encoded);
            if !decoded.trim().is_empty() {
                return Some(decoded);
            }
        }
    }
    for part in header.split(';') {
        let part = part.trim();
        if let Some(value) = part.strip_prefix("filename=") {
            let value = value.trim().trim_matches('"');
            if !value.trim().is_empty() {
                return Some(value.to_string());
            }
        }
    }
    None
}

fn name_from_url(parsed: &Url) -> String {
    let last = parsed
        .path_segments()
        .and_then(|segments| segments.last())
        .unwrap_or("");
    let decoded = percent_decode(last);
    if decoded.trim().is_empty() {
        "download".to_string()
    } else {
        sanitize_download_filename(&decoded)
    }
}

/// Build the HTTP agent used for probes and transfers, honoring an optional
/// user proxy (http/https/socks4/socks5).
fn build_agent(proxy_url: Option<&str>) -> Result<ureq::Agent, String> {
    let mut builder = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(20))
        .redirects(5);
    if let Some(raw) = proxy_url.map(str::trim).filter(|raw| !raw.is_empty()) {
        let proxy = ureq::Proxy::new(raw).map_err(|e| format!("Invalid proxy URL: {e}"))?;
        builder = builder.proxy(proxy);
    }
    Ok(builder.build())
}

/// Probe a URL without downloading the body: request the first byte and read
/// back the size, type, suggested name and danger classification.
pub fn probe_download(
    raw_url: &str,
    cookie_header: Option<&str>,
    proxy_url: Option<&str>,
) -> Result<DownloadMeta, String> {
    let parsed = parse_web_url(raw_url)?;
    let agent = build_agent(proxy_url)?;

    let mut request = agent
        .get(parsed.as_str())
        .set("User-Agent", USER_AGENT)
        .set("Accept-Encoding", "identity")
        .set("Range", "bytes=0-0");
    if let Some(cookie_header) = cookie_header {
        request = request.set("Cookie", cookie_header);
    }
    let response = request.call()
        .map_err(|error| match error {
            ureq::Error::Status(code, _) => format!("HTTP {code}"),
            ureq::Error::Transport(transport) => format!("Network error: {transport}"),
        })?;

    let status = response.status();
    if status != 200 && status != 206 {
        return Err(format!("HTTP {status}"));
    }

    let final_url = response.get_url().to_string();
    let content_type = response
        .header("content-type")
        .map(|value| {
            value
                .split(';')
                .next()
                .unwrap_or(value)
                .trim()
                .to_ascii_lowercase()
        })
        .filter(|value| !value.is_empty());

    let total_bytes = if status == 206 {
        parse_content_range_total(response.header("content-range"))
    } else {
        response
            .header("content-length")
            .and_then(|value| value.trim().parse::<u64>().ok())
    };

    let file_name = response
        .header("content-disposition")
        .and_then(filename_from_content_disposition)
        .or_else(|| {
            Url::parse(&final_url).ok().and_then(|url| {
                url.path_segments()
                    .and_then(|segments| segments.last())
                    .map(|segment| percent_decode(segment))
            })
        })
        .filter(|name| !name.trim().is_empty())
        .map(|name| sanitize_download_filename(&name))
        .unwrap_or_else(|| "download".to_string());

    let danger = assess_download_danger(&file_name, content_type.as_deref());

    Ok(DownloadMeta {
        file_name,
        content_type: content_type.unwrap_or_else(|| "application/octet-stream".to_string()),
        total_bytes,
        final_url,
        danger,
    })
}

// ---------------------------------------------------------------------------
// Starting downloads
// ---------------------------------------------------------------------------

struct DownloadJob {
    id: String,
    url: String,
    target: PathBuf,
    file_name: String,
    tab_id: Option<String>,
    is_private: bool,
    started_at: u64,
    danger: Option<DownloadDangerInfo>,
    mime_type: Option<String>,
    total_bytes: Option<u64>,
    referer: Option<String>,
    cookies: Option<String>,
}

fn suggested_target(app: &AppHandle, shared: &SharedBrowserState, file_name: &str) -> PathBuf {
    let dir = resolve_download_dir(app);
    match shared.lock() {
        Ok(guard) => unique_download_path(&dir, file_name, &guard.reserved_download_paths),
        Err(_) => dir.join(file_name),
    }
}

fn reserve_target(
    app: &AppHandle,
    shared: &SharedBrowserState,
    file_name: &str,
) -> Result<PathBuf, String> {
    let dir = resolve_download_dir(app);
    let mut guard = shared.lock().map_err(|_| "State lock failed".to_string())?;
    let target = unique_download_path(&dir, file_name, &guard.reserved_download_paths);
    guard
        .reserved_download_paths
        .insert(target.to_string_lossy().to_string());
    Ok(target)
}

fn start_download_thread(
    app: AppHandle,
    shared: SharedBrowserState,
    job: DownloadJob,
    emit_started: bool,
) -> Result<(), String> {
    let control = DownloadControl::new(
        job.file_name.clone(),
        job.url.clone(),
        job.tab_id.clone(),
        job.is_private,
        job.started_at,
        job.danger.clone(),
        job.mime_type.clone(),
        job.total_bytes,
        job.target.clone(),
    );
    {
        let mut guard = shared.lock().map_err(|_| "State lock failed".to_string())?;
        if guard.download_manager.handles.contains_key(&job.id) {
            return Err("A download with this id is already running.".to_string());
        }
        guard
            .download_manager
            .handles
            .insert(job.id.clone(), control.clone());
    }

    if emit_started {
        emit(
            &app,
            NativeDownloadEvent {
                id: job.id.clone(),
                tab_id: job.tab_id.clone(),
                file_name: job.file_name.clone(),
                status: "started".to_string(),
                path: Some(job.target.to_string_lossy().to_string()),
                url: Some(job.url.clone()),
                is_private: job.is_private,
                started_at: Some(job.started_at),
                completed_at: None,
                received_bytes: Some(0),
                total_bytes: job.total_bytes,
                speed_bytes_per_sec: None,
                danger: job.danger.clone(),
                mime_type: job.mime_type.clone(),
                awaiting_path: None,
            },
        );
    }

    let app_for_thread = app.clone();
    let shared_for_thread = Arc::clone(&shared);
    tauri::async_runtime::spawn_blocking(move || {
        run_download(app_for_thread, shared_for_thread, control, job);
    });
    Ok(())
}

/// Called for downloads initiated inside a WebView (anchor `download`, or a
/// `Content-Disposition: attachment` navigation). Probes first so dangerous
/// files can be blocked and "ask where to save" can hold the transfer.
pub fn handle_webview_download(
    app: &AppHandle,
    shared: &SharedBrowserState,
    tab_id: Option<String>,
    is_private: bool,
    url: &str,
    suggested_name: Option<String>,
    referer: Option<String>,
) -> Result<(), String> {
    let parsed = parse_web_url(url)?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http/https downloads are supported.".to_string());
    }

    let id = next_download_id();
    let started_at = now_millis();
    let (block_dangerous, ask_where, proxy_url) = {
        let guard = shared.lock().map_err(|_| "State lock failed".to_string())?;
        (
            guard.privacy.block_dangerous_downloads,
            guard.privacy.ask_where_to_save,
            guard.privacy.proxy_url.clone(),
        )
    };

    let tab_label = tab_id
        .as_deref()
        .and_then(|tab| shared.lock().ok()?.tab_labels.get(tab).cloned());
    let cookie_header = webview_cookie_header(app, &parsed, tab_label.as_deref());
    let meta = probe_download(url, cookie_header.as_deref(), proxy_url.as_deref()).ok();
    let file_name = meta
        .as_ref()
        .map(|probe| probe.file_name.clone())
        .or_else(|| suggested_name.map(|name| sanitize_download_filename(&name)))
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| name_from_url(&parsed));
    let content_type = meta.as_ref().map(|probe| probe.content_type.clone());
    let total_bytes = meta.as_ref().and_then(|probe| probe.total_bytes);
    let danger = meta
        .as_ref()
        .and_then(|probe| probe.danger.clone())
        .or_else(|| assess_download_danger(&file_name, content_type.as_deref()));

    // Dangerous files wait for an explicit "Keep anyway" unless the user has
    // turned the safety check off.
    if let Some(ref info) = danger {
        if info.level == "dangerous" && block_dangerous {
            let target = suggested_target(app, shared, &file_name);
            let pending = PendingDownload {
                url: url.to_string(),
                file_name: file_name.clone(),
                suggested_path: target,
                danger: Some(info.clone()),
                mime_type: content_type.clone(),
                total_bytes,
                tab_id: tab_id.clone(),
                is_private,
                started_at,
                referer,
                cookies: cookie_header.clone(),
            };
            shared
                .lock()
                .map_err(|_| "State lock failed".to_string())?
                .download_manager
                .pending
                .insert(id.clone(), pending);
            emit(
                app,
                NativeDownloadEvent {
                    id,
                    tab_id,
                    file_name,
                    status: "blocked".to_string(),
                    path: None,
                    url: Some(url.to_string()),
                    is_private,
                    started_at: Some(started_at),
                    completed_at: None,
                    received_bytes: None,
                    total_bytes,
                    speed_bytes_per_sec: None,
                    danger: Some(info.clone()),
                    mime_type: content_type,
                    awaiting_path: None,
                },
            );
            return Ok(());
        }
    }

    if ask_where {
        let target = suggested_target(app, shared, &file_name);
        let pending = PendingDownload {
            url: url.to_string(),
            file_name: file_name.clone(),
            suggested_path: target,
            danger: danger.clone(),
            mime_type: content_type.clone(),
            total_bytes,
            tab_id: tab_id.clone(),
            is_private,
            started_at,
            referer,
            cookies: cookie_header.clone(),
        };
        shared
            .lock()
            .map_err(|_| "State lock failed".to_string())?
            .download_manager
            .pending
            .insert(id.clone(), pending);
        emit(
            app,
            NativeDownloadEvent {
                id,
                tab_id,
                file_name,
                status: "started".to_string(),
                path: None,
                url: Some(url.to_string()),
                is_private,
                started_at: Some(started_at),
                completed_at: None,
                received_bytes: Some(0),
                total_bytes,
                speed_bytes_per_sec: None,
                danger,
                mime_type: content_type,
                awaiting_path: Some(true),
            },
        );
        return Ok(());
    }

    let target = reserve_target(app, shared, &file_name)?;
    let final_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_string())
        .unwrap_or(file_name);
    let job = DownloadJob {
        id,
        url: url.to_string(),
        target,
        file_name: final_name,
        tab_id,
        is_private,
        started_at,
        danger,
        mime_type: content_type,
        total_bytes,
        referer,
        cookies: cookie_header,
    };
    start_download_thread(app.clone(), Arc::clone(shared), job, true)
}

// ---------------------------------------------------------------------------
// Transfer loop
// ---------------------------------------------------------------------------

enum Outcome {
    Finished { received: u64, total: Option<u64> },
    Cancelled,
}

/// Returns false when the download was cancelled while paused.
fn wait_if_paused(control: &DownloadControl) -> bool {
    let mut paused = match control.paused.lock() {
        Ok(guard) => guard,
        Err(_) => return !control.cancel.load(Ordering::SeqCst),
    };
    while *paused && !control.cancel.load(Ordering::SeqCst) {
        paused = match control.cv.wait(paused) {
            Ok(guard) => guard,
            Err(_) => return false,
        };
    }
    !control.cancel.load(Ordering::SeqCst)
}

fn emit_progress(
    app: &AppHandle,
    control: &DownloadControl,
    id: &str,
    received: u64,
    total: Option<u64>,
    speed: f64,
) {
    emit(
        app,
        NativeDownloadEvent {
            id: id.to_string(),
            tab_id: control.tab_id.clone(),
            file_name: control.file_name.clone(),
            status: "progress".to_string(),
            path: Some(control.path.to_string_lossy().to_string()),
            url: Some(control.url.clone()),
            is_private: control.is_private,
            started_at: Some(control.started_at),
            completed_at: None,
            received_bytes: Some(received),
            total_bytes: total,
            speed_bytes_per_sec: Some(speed),
            danger: control.danger.clone(),
            mime_type: control.mime_type.clone(),
            awaiting_path: None,
        },
    );
}

fn download_body(
    app: &AppHandle,
    control: &DownloadControl,
    job: &DownloadJob,
) -> Result<Outcome, String> {
    let proxy_url = app
        .state::<crate::state::SharedBrowserState>()
        .lock()
        .ok()
        .and_then(|guard| guard.privacy.proxy_url.clone());
    let agent = build_agent(proxy_url.as_deref())?;

    let mut request = agent
        .get(&job.url)
        .set("User-Agent", USER_AGENT)
        .set("Accept-Encoding", "identity");
    if let Some(ref referer) = job.referer {
        if !referer.is_empty() {
            request = request.set("Referer", referer);
        }
    }
    if let Some(ref cookies) = job.cookies {
        request = request.set("Cookie", cookies);
    }

    let response = request.call().map_err(|error| match error {
        ureq::Error::Status(code, _) => format!("HTTP {code}"),
        ureq::Error::Transport(transport) => format!("Network error: {transport}"),
    })?;

    let status = response.status();
    if status != 200 && status != 206 {
        return Err(format!("HTTP {status}"));
    }

    let total = if status == 206 {
        parse_content_range_total(response.header("content-range")).or(job.total_bytes)
    } else {
        response
            .header("content-length")
            .and_then(|value| value.trim().parse::<u64>().ok())
            .or(job.total_bytes)
    };

    let mut file = File::create(&job.target).map_err(|error| {
        format!(
            "Could not create {}: {error}",
            job.target.to_string_lossy()
        )
    })?;
    let mut reader = response.into_reader();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_bytes: u64 = 0;

    loop {
        if control.cancel.load(Ordering::SeqCst) {
            let _ = file.flush();
            return Ok(Outcome::Cancelled);
        }
        if !wait_if_paused(control) {
            let _ = file.flush();
            return Ok(Outcome::Cancelled);
        }

        match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                file.write_all(&buffer[..read])
                    .map_err(|error| format!("Could not write the download: {error}"))?;
                received += read as u64;

                let now = Instant::now();
                let elapsed = now.duration_since(last_emit);
                if elapsed >= PROGRESS_INTERVAL {
                    let seconds = elapsed.as_secs_f64();
                    let speed = if seconds > 0.0 {
                        (received - last_bytes) as f64 / seconds
                    } else {
                        0.0
                    };
                    last_emit = now;
                    last_bytes = received;
                    emit_progress(app, control, &job.id, received, total, speed);
                }
            }
            Err(error) => {
                if control.cancel.load(Ordering::SeqCst) {
                    return Ok(Outcome::Cancelled);
                }
                return Err(format!("Download interrupted: {error}"));
            }
        }
    }

    file.flush()
        .map_err(|error| format!("Could not finish the download: {error}"))?;
    Ok(Outcome::Finished { received, total })
}

fn run_download(
    app: AppHandle,
    shared: SharedBrowserState,
    control: Arc<DownloadControl>,
    job: DownloadJob,
) {
    let result = download_body(&app, &control, &job);

    if let Ok(mut guard) = shared.lock() {
        guard.download_manager.handles.remove(&job.id);
        guard
            .reserved_download_paths
            .remove(&job.target.to_string_lossy().to_string());
    }

    match result {
        Ok(Outcome::Finished { received, total }) => {
            if let Ok(mut guard) = shared.lock() {
                let canonical = std::fs::canonicalize(&job.target)
                    .unwrap_or_else(|_| job.target.clone());
                guard
                    .downloaded_paths
                    .insert(canonical.to_string_lossy().to_string());
                if job.is_private {
                    guard
                        .private_downloads
                        .insert(job.target.to_string_lossy().to_string());
                } else {
                    // Remember non-private files across restarts so "Open
                    // file"/"Show in folder" keep working for save-as paths
                    // outside the default download folder.
                    persist_downloaded_paths(&app, &guard.downloaded_paths);
                }
            }
            let final_total = total.or(Some(received)).filter(|value| *value > 0);
            emit(
                &app,
                NativeDownloadEvent {
                    id: job.id,
                    tab_id: job.tab_id,
                    file_name: job.file_name,
                    status: "finished".to_string(),
                    path: Some(job.target.to_string_lossy().to_string()),
                    url: Some(job.url),
                    is_private: job.is_private,
                    started_at: Some(job.started_at),
                    completed_at: Some(now_millis()),
                    received_bytes: Some(received),
                    total_bytes: final_total,
                    speed_bytes_per_sec: None,
                    danger: job.danger,
                    mime_type: job.mime_type,
                    awaiting_path: None,
                },
            );
        }
        Ok(Outcome::Cancelled) => {
            let _ = std::fs::remove_file(&job.target);
            if let Ok(mut guard) = shared.lock() {
                guard
                    .private_downloads
                    .remove(&job.target.to_string_lossy().to_string());
            }
            emit(
                &app,
                NativeDownloadEvent {
                    id: job.id,
                    tab_id: job.tab_id,
                    file_name: job.file_name,
                    status: "cancelled".to_string(),
                    path: None,
                    url: Some(job.url),
                    is_private: job.is_private,
                    started_at: Some(job.started_at),
                    completed_at: Some(now_millis()),
                    received_bytes: None,
                    total_bytes: job.total_bytes,
                    speed_bytes_per_sec: None,
                    danger: job.danger,
                    mime_type: job.mime_type,
                    awaiting_path: None,
                },
            );
        }
        Err(error) => {
            let _ = std::fs::remove_file(&job.target);
            if let Ok(mut guard) = shared.lock() {
                guard
                    .private_downloads
                    .remove(&job.target.to_string_lossy().to_string());
            }
            eprintln!("[Neel Native] download {} failed: {}", job.id, error);
            emit(
                &app,
                NativeDownloadEvent {
                    id: job.id,
                    tab_id: job.tab_id,
                    file_name: job.file_name,
                    status: "failed".to_string(),
                    path: None,
                    url: Some(job.url),
                    is_private: job.is_private,
                    started_at: Some(job.started_at),
                    completed_at: Some(now_millis()),
                    received_bytes: None,
                    total_bytes: job.total_bytes,
                    speed_bytes_per_sec: None,
                    danger: job.danger,
                    mime_type: job.mime_type,
                    awaiting_path: None,
                },
            );
        }
    }
}

fn event_for_control(control: &DownloadControl, id: &str, status: &str) -> NativeDownloadEvent {
    NativeDownloadEvent {
        id: id.to_string(),
        tab_id: control.tab_id.clone(),
        file_name: control.file_name.clone(),
        status: status.to_string(),
        path: Some(control.path.to_string_lossy().to_string()),
        url: Some(control.url.clone()),
        is_private: control.is_private,
        started_at: Some(control.started_at),
        completed_at: None,
        received_bytes: None,
        total_bytes: control.total_bytes,
        speed_bytes_per_sec: None,
        danger: control.danger.clone(),
        mime_type: control.mime_type.clone(),
        awaiting_path: None,
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn download_meta(app: AppHandle, url: String) -> Result<DownloadMeta, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let parsed = parse_web_url(&url)?;
        let cookie_header = webview_cookie_header(&app, &parsed, None);
        let proxy_url = app
            .state::<crate::state::SharedBrowserState>()
            .lock()
            .ok()
            .and_then(|guard| guard.privacy.proxy_url.clone());
        probe_download(&url, cookie_header.as_deref(), proxy_url.as_deref())
    })
    .await
    .map_err(|error| format!("Download probe failed: {error}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn download_start(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    id: String,
    url: String,
    path: Option<String>,
    file_name: Option<String>,
    is_private: Option<bool>,
    confirm_danger: Option<bool>,
) -> Result<(), String> {
    let parsed = parse_web_url(&url)?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http/https downloads are supported.".to_string());
    }

    let confirm = confirm_danger.unwrap_or(false);
    let private_hint = is_private.unwrap_or(false);
    let (block_dangerous, ask_where) = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        (
            guard.privacy.block_dangerous_downloads,
            guard.privacy.ask_where_to_save,
        )
    };
    let shared = Arc::clone(&*state);

    let pending = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.download_manager.pending.remove(&id)
    };

    let (
        resolved_name,
        tab_id,
        is_private,
        started_at,
        danger,
        mime_type,
        total_bytes,
        referer,
        cookies,
        suggested,
    ) = match pending {
        Some(pending) => (
            pending.file_name,
            pending.tab_id,
            pending.is_private,
            pending.started_at,
            pending.danger,
            pending.mime_type,
            pending.total_bytes,
            pending.referer,
            pending.cookies,
            Some(pending.suggested_path),
        ),
        None => {
            let name = file_name
                .map(|name| sanitize_download_filename(&name))
                .filter(|name| !name.trim().is_empty())
                .unwrap_or_else(|| name_from_url(&parsed));
            let cookie_header = webview_cookie_header(&app, &parsed, None);
            (
                name,
                None,
                private_hint,
                now_millis(),
                None,
                None,
                None,
                None,
                cookie_header,
                None,
            )
        }
    };

    // Safety net for downloads that were not probed by the UI (e.g. "Keep
    // anyway" on a blocked engine download).
    if let Some(ref info) = danger {
        if info.level == "dangerous" && block_dangerous && !confirm {
            let target = suggested
                .clone()
                .unwrap_or_else(|| suggested_target(&app, &shared, &resolved_name));
            let pending = PendingDownload {
                url: url.clone(),
                file_name: resolved_name.clone(),
                suggested_path: target,
                danger: Some(info.clone()),
                mime_type: mime_type.clone(),
                total_bytes,
                tab_id: tab_id.clone(),
                is_private,
                started_at,
                referer: referer.clone(),
                cookies: cookies.clone(),
            };
            shared
                .lock()
                .map_err(|_| "State lock failed".to_string())?
                .download_manager
                .pending
                .insert(id.clone(), pending);
            emit(
                &app,
                NativeDownloadEvent {
                    id,
                    tab_id,
                    file_name: resolved_name,
                    status: "blocked".to_string(),
                    path: None,
                    url: Some(url),
                    is_private,
                    started_at: Some(started_at),
                    completed_at: None,
                    received_bytes: None,
                    total_bytes,
                    speed_bytes_per_sec: None,
                    danger: danger.clone(),
                    mime_type,
                    awaiting_path: None,
                },
            );
            return Ok(());
        }
    }

    // "Ask where to save" for a download that was held before starting (the
    // normal UI flow opens the picker itself and passes `path`).
    if path.is_none() && ask_where {
        let target = suggested
            .clone()
            .unwrap_or_else(|| suggested_target(&app, &shared, &resolved_name));
        let pending = PendingDownload {
            url: url.clone(),
            file_name: resolved_name.clone(),
            suggested_path: target,
            danger: danger.clone(),
            mime_type: mime_type.clone(),
            total_bytes,
            tab_id: tab_id.clone(),
            is_private,
            started_at,
            referer: referer.clone(),
            cookies: cookies.clone(),
        };
        shared
            .lock()
            .map_err(|_| "State lock failed".to_string())?
            .download_manager
            .pending
            .insert(id.clone(), pending);
        emit(
            &app,
            NativeDownloadEvent {
                id,
                tab_id,
                file_name: resolved_name,
                status: "started".to_string(),
                path: None,
                url: Some(url),
                is_private,
                started_at: Some(started_at),
                completed_at: None,
                received_bytes: Some(0),
                total_bytes,
                speed_bytes_per_sec: None,
                danger,
                mime_type,
                awaiting_path: Some(true),
            },
        );
        return Ok(());
    }

    let target = match path {
        Some(raw) if !raw.trim().is_empty() => {
            let candidate = PathBuf::from(&raw);
            let candidate = if candidate.is_absolute() {
                candidate
            } else {
                resolve_download_dir(&app).join(candidate)
            };
            if let Some(parent) = candidate.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|error| format!("Could not create the save folder: {error}"))?;
            }
            let mut guard = shared.lock().map_err(|_| "State lock failed".to_string())?;
            guard
                .reserved_download_paths
                .insert(candidate.to_string_lossy().to_string());
            candidate
        }
        _ => {
            let dir = resolve_download_dir(&app);
            let mut guard = shared.lock().map_err(|_| "State lock failed".to_string())?;
            let candidate = suggested.unwrap_or_else(|| dir.join(&resolved_name));
            let candidate_key = candidate.to_string_lossy().to_string();
            let target = if !candidate.exists() && !guard.reserved_download_paths.contains(&candidate_key)
            {
                candidate
            } else {
                unique_download_path(&dir, &resolved_name, &guard.reserved_download_paths)
            };
            guard
                .reserved_download_paths
                .insert(target.to_string_lossy().to_string());
            target
        }
    };

    let final_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.to_string())
        .unwrap_or(resolved_name);

    let job = DownloadJob {
        id,
        url,
        target,
        file_name: final_name,
        tab_id,
        is_private,
        started_at,
        danger,
        mime_type,
        total_bytes,
        referer,
        cookies,
    };
    start_download_thread(app, shared, job, false)
}

#[tauri::command]
pub fn download_pause(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    id: String,
) -> Result<(), String> {
    let control = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard
            .download_manager
            .handles
            .get(&id)
            .cloned()
            .ok_or_else(|| "This download is not running.".to_string())?
    };
    {
        let mut paused = control
            .paused
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        *paused = true;
    }
    emit(&app, event_for_control(&control, &id, "paused"));
    Ok(())
}

#[tauri::command]
pub fn download_resume(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    id: String,
) -> Result<(), String> {
    let control = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard
            .download_manager
            .handles
            .get(&id)
            .cloned()
            .ok_or_else(|| "This download is not running.".to_string())?
    };
    {
        let mut paused = control
            .paused
            .lock()
            .map_err(|_| "State lock failed".to_string())?;
        *paused = false;
    }
    control.cv.notify_all();
    emit(&app, event_for_control(&control, &id, "resumed"));
    Ok(())
}

#[tauri::command]
pub fn download_cancel(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    id: String,
) -> Result<(), String> {
    let (control, pending) = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        let control = guard.download_manager.handles.get(&id).cloned();
        let pending = guard.download_manager.pending.remove(&id);
        (control, pending)
    };

    if let Some(control) = control {
        control.cancel.store(true, Ordering::SeqCst);
        if let Ok(mut paused) = control.paused.lock() {
            *paused = false;
        }
        control.cv.notify_all();
        return Ok(());
    }

    if let Some(pending) = pending {
        emit(
            &app,
            NativeDownloadEvent {
                id,
                tab_id: pending.tab_id,
                file_name: pending.file_name,
                status: "cancelled".to_string(),
                path: None,
                url: Some(pending.url),
                is_private: pending.is_private,
                started_at: Some(pending.started_at),
                completed_at: Some(now_millis()),
                received_bytes: None,
                total_bytes: pending.total_bytes,
                speed_bytes_per_sec: None,
                danger: pending.danger,
                mime_type: pending.mime_type,
                awaiting_path: None,
            },
        );
    }
    Ok(())
}

#[tauri::command]
pub fn download_discard(state: State<'_, SharedBrowserState>, id: String) -> Result<(), String> {
    let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
    guard.download_manager.pending.remove(&id);
    if let Some(control) = guard.download_manager.handles.get(&id).cloned() {
        control.cancel.store(true, Ordering::SeqCst);
        if let Ok(mut paused) = control.paused.lock() {
            *paused = false;
        }
        control.cv.notify_all();
    }
    Ok(())
}

#[tauri::command]
pub async fn pick_download_path(
    app: AppHandle,
    suggested_name: String,
) -> Result<Option<String>, String> {
    let safe_name = sanitize_download_filename(&suggested_name);
    let start_dir = resolve_download_dir(&app);
    let picked = app
        .dialog()
        .file()
        .set_title("Save file")
        .set_directory(&start_dir)
        .set_file_name(safe_name)
        .blocking_save_file();

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|error| format!("Could not read the selected path: {error}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}
