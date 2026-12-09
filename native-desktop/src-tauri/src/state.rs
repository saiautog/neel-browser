use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewportRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Default for ViewportRect {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 84.0,
            width: 1280.0,
            height: 736.0,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeViewportPane {
    pub tab_id: String,
    pub rect: ViewportRect,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacySettings {
    pub shield_enabled: bool,
    pub https_only: bool,
    pub cosmetic_blocking: bool,
    #[serde(default = "default_true")]
    pub strip_tracking_params: bool,
    #[serde(default)]
    pub low_bandwidth: bool,
    pub disabled_hosts: Vec<String>,
    #[serde(default = "default_true")]
    pub block_dangerous_downloads: bool,
    #[serde(default)]
    pub ask_where_to_save: bool,
    /// Opt-in proxy for child webviews and native downloads (http/https/socks).
    #[serde(default)]
    pub proxy_url: Option<String>,
    #[serde(default)]
    pub block_canvas_fingerprint: bool,
    #[serde(default)]
    pub block_audio_fingerprint: bool,
    #[serde(default)]
    pub block_webrtc_local_ip: bool,
}

fn default_true() -> bool {
    true
}

impl Default for PrivacySettings {
    fn default() -> Self {
        Self {
            shield_enabled: true,
            https_only: true,
            cosmetic_blocking: true,
            strip_tracking_params: true,
            low_bandwidth: false,
            disabled_hosts: Vec::new(),
            block_dangerous_downloads: true,
            ask_where_to_save: false,
            proxy_url: None,
            block_canvas_fingerprint: false,
            block_audio_fingerprint: false,
            block_webrtc_local_ip: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeNavEvent {
    pub tab_id: String,
    pub url: String,
    pub phase: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeTitleEvent {
    pub tab_id: String,
    pub title: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeOpenTabEvent {
    pub url: String,
    pub source_tab_id: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeHttpBlockedEvent {
    pub tab_id: String,
    pub url: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadDangerInfo {
    pub level: String, // "dangerous" | "warning"
    pub reason: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDownloadEvent {
    pub id: String,
    pub tab_id: Option<String>,
    pub file_name: String,
    pub status: String,
    pub path: Option<String>,
    pub url: Option<String>,
    pub is_private: bool,
    pub started_at: Option<u64>,
    pub completed_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub received_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speed_bytes_per_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub danger: Option<DownloadDangerInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub awaiting_path: Option<bool>,
}

/// Find-in-page statistics reported back to the UI after a find pass.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeFindStatsEvent {
    pub tab_id: String,
    pub count: u32,
    pub active: u32,
}

/// Pause/cancel flags plus the event metadata shared between the UI commands
/// and the download thread.
pub struct DownloadControl {
    pub cancel: AtomicBool,
    pub paused: Mutex<bool>,
    pub cv: Condvar,
    pub file_name: String,
    pub url: String,
    pub tab_id: Option<String>,
    pub is_private: bool,
    pub started_at: u64,
    pub danger: Option<DownloadDangerInfo>,
    pub mime_type: Option<String>,
    pub total_bytes: Option<u64>,
    pub path: PathBuf,
}

impl DownloadControl {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        file_name: String,
        url: String,
        tab_id: Option<String>,
        is_private: bool,
        started_at: u64,
        danger: Option<DownloadDangerInfo>,
        mime_type: Option<String>,
        total_bytes: Option<u64>,
        path: PathBuf,
    ) -> Arc<Self> {
        Arc::new(Self {
            cancel: AtomicBool::new(false),
            paused: Mutex::new(false),
            cv: Condvar::new(),
            file_name,
            url,
            tab_id,
            is_private,
            started_at,
            danger,
            mime_type,
            total_bytes,
            path,
        })
    }
}

/// A download that is blocked (dangerous) or waiting for a save location.
pub struct PendingDownload {
    pub url: String,
    pub file_name: String,
    pub suggested_path: PathBuf,
    pub danger: Option<DownloadDangerInfo>,
    pub mime_type: Option<String>,
    pub total_bytes: Option<u64>,
    pub tab_id: Option<String>,
    pub is_private: bool,
    pub started_at: u64,
    pub referer: Option<String>,
    /// Cookie header captured from the requesting webview so "Keep anyway"
    /// and save-as flows resume with the same session.
    pub cookies: Option<String>,
}

#[derive(Default)]
pub struct DownloadManager {
    pub handles: HashMap<String, Arc<DownloadControl>>,
    pub pending: HashMap<String, PendingDownload>,
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[derive(Default)]
pub struct BrowserState {
    pub visible_panes: Vec<NativeViewportPane>,
    pub viewport_visible: bool,
    pub tab_labels: HashMap<String, String>,
    pub tab_generations: HashMap<String, u64>,
    pub tab_urls: HashMap<String, String>,
    pub tab_private: HashSet<String>,
    pub tab_rects: HashMap<String, ViewportRect>,
    pub tab_http_allowed_hosts: HashMap<String, HashSet<String>>,
    pub private_downloads: HashSet<String>,
    pub reserved_download_paths: HashSet<String>,
    /// http/https downloads this app intentionally took over from WebView2
    /// (url -> millis). Their `Finished { success: false }` event must not
    /// create a phantom "Failed" item — the Rust manager reports the outcome.
    pub suppressed_webview_downloads: HashMap<String, u64>,
    /// Canonical paths of files this browser finished downloading. Opening or
    /// revealing is allowed for these even when the user saved outside the
    /// default download folder.
    pub downloaded_paths: HashSet<String>,
    pub download_dir: Option<String>,
    pub muted_tabs: HashSet<String>,
    pub tab_zooms: HashMap<String, f64>,
    pub tab_scroll: HashMap<String, (f64, f64)>,
    pub privacy: PrivacySettings,
    pub download_manager: DownloadManager,
}

pub type SharedBrowserState = Arc<Mutex<BrowserState>>;
