use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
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
    pub download_dir: Option<String>,
    pub muted_tabs: HashSet<String>,
    pub tab_zooms: HashMap<String, f64>,
    pub tab_scroll: HashMap<String, (f64, f64)>,
    pub privacy: PrivacySettings,
}

pub type SharedBrowserState = Arc<Mutex<BrowserState>>;
