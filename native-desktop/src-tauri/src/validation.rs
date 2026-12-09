use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use url::Url;

use crate::state::{SharedBrowserState, ViewportRect};

pub fn webview_label_for_tab(tab_id: &str) -> String {
    let clean: String = tab_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(40)
        .collect();
    format!("neel-tab-{}", clean)
}

pub fn normalize_host(host: &str) -> String {
    let lower = host.trim().to_ascii_lowercase();
    lower.strip_prefix("www.").unwrap_or(&lower).to_string()
}

pub fn validate_tab_id(tab_id: &str) -> Result<(), String> {
    if tab_id.is_empty() || tab_id.len() > 40 {
        return Err("Invalid tab identifier.".to_string());
    }
    if !tab_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(
            "Tab identifiers may only contain letters, numbers, hyphens, and underscores."
                .to_string(),
        );
    }
    Ok(())
}

pub fn validate_rect(rect: &ViewportRect) -> Result<ViewportRect, String> {
    let values = [rect.x, rect.y, rect.width, rect.height];
    if values.iter().any(|v| !v.is_finite()) {
        return Err("Viewport coordinates must be finite numbers.".to_string());
    }
    if !(-16_384.0..=16_384.0).contains(&rect.x) || !(-16_384.0..=16_384.0).contains(&rect.y) {
        return Err("Viewport position is out of range.".to_string());
    }
    if !(120.0..=8_192.0).contains(&rect.width) || !(120.0..=8_192.0).contains(&rect.height) {
        return Err("Viewport size is out of range.".to_string());
    }
    Ok(rect.clone())
}

pub fn validate_scroll(x: f64, y: f64) -> Result<(f64, f64), String> {
    if !x.is_finite() || !y.is_finite() {
        return Err("Scroll coordinates must be finite numbers.".to_string());
    }
    if !(-1_000_000.0..=1_000_000.0).contains(&x) || !(-1_000_000.0..=1_000_000.0).contains(&y) {
        return Err("Scroll coordinates are out of range.".to_string());
    }
    Ok((x, y))
}

pub fn parse_web_url(raw: &str) -> Result<Url, String> {
    if raw.is_empty() || raw.len() > 8_192 {
        return Err("URL must be between 1 and 8192 characters.".to_string());
    }
    let parsed = Url::parse(raw).map_err(|e| format!("Invalid URL: {}", e))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http and https URLs are supported.".to_string());
    }
    if parsed.host_str().unwrap_or_default().is_empty() {
        return Err("URL must include a hostname.".to_string());
    }
    Ok(parsed)
}

pub fn upgrade_to_https(parsed: &mut Url) -> Result<(), String> {
    let explicit_http_port = parsed.port() == Some(80);
    parsed
        .set_scheme("https")
        .map_err(|_| "Failed to upgrade HTTP URL to HTTPS".to_string())?;
    if explicit_http_port {
        parsed
            .set_port(None)
            .map_err(|_| "Failed to clear stale HTTP port during HTTPS upgrade".to_string())?;
    }
    Ok(())
}

pub fn sanitize_download_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("download").trim();
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .take(120)
        .collect();
    let trimmed = cleaned.trim_matches('.').trim();
    if trimmed.is_empty() {
        return "neel-download".to_string();
    }

    const RESERVED_NAMES: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    if RESERVED_NAMES.contains(&stem.as_str()) {
        format!("neel-{}", trimmed)
    } else {
        trimmed.to_string()
    }
}

pub fn unique_download_path(dir: &Path, safe_name: &str, reserved: &HashSet<String>) -> PathBuf {
    let is_available =
        |path: &PathBuf| !path.exists() && !reserved.contains(&path.to_string_lossy().to_string());
    let candidate = dir.join(safe_name);
    if is_available(&candidate) {
        return candidate;
    }
    let path = Path::new(safe_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("neel-download");
    let ext = path.extension().and_then(|s| s.to_str());

    for n in 1..=999 {
        let numbered = match ext {
            Some(e) if !e.is_empty() => format!("{} ({}).{}", stem, n, e),
            _ => format!("{} ({})", stem, n),
        };
        let next = dir.join(numbered);
        if is_available(&next) {
            return next;
        }
    }
    candidate
}

/// Resolve the configured download folder (user-chosen or system Downloads).
fn configured_download_dir(app: &AppHandle) -> PathBuf {
    if let Ok(guard) = app.state::<crate::state::SharedBrowserState>().lock() {
        if let Some(ref dir) = guard.download_dir {
            let path = PathBuf::from(dir);
            if path.is_dir() {
                return path;
            }
        }
    }
    app.path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
}

pub fn validated_download_path(app: &AppHandle, raw_path: &str) -> Result<PathBuf, String> {
    if raw_path.trim().is_empty() {
        return Err("No downloaded file path was provided.".to_string());
    }

    let download_dir = configured_download_dir(app);
    let candidate = {
        let path = PathBuf::from(raw_path);
        if path.is_absolute() {
            path
        } else {
            download_dir.join(path)
        }
    };

    let canonical_dir = download_dir
        .canonicalize()
        .unwrap_or_else(|_| download_dir.clone());
    let canonical_path = candidate
        .canonicalize()
        .map_err(|_| "That downloaded file no longer exists.".to_string())?;

    let known_download = app
        .state::<SharedBrowserState>()
        .lock()
        .map(|guard| {
            guard
                .downloaded_paths
                .contains(&canonical_path.to_string_lossy().to_string())
        })
        .unwrap_or(false);

    if !canonical_path.starts_with(&canonical_dir) && !known_download {
        return Err("Refusing to open a file outside the download folder.".to_string());
    }
    if !canonical_path.is_file() {
        return Err("That downloaded file no longer exists.".to_string());
    }

    Ok(canonical_path)
}
