mod capture;
mod commands;
mod downloads;
mod shield;
mod state;
mod validation;

use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, WindowEvent};

use state::{BrowserState, SharedBrowserState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared_state: SharedBrowserState = Arc::new(Mutex::new(BrowserState::default()));

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(shared_state)
        .setup(|app| {
            // Restore the allow-list of downloaded files from the previous
            // session so "Open file"/"Show in folder" keep working across
            // restarts (including files saved outside the default folder).
            let paths = downloads::load_downloaded_paths(app.handle());
            if !paths.is_empty() {
                if let Ok(mut guard) = app.state::<SharedBrowserState>().lock() {
                    guard.downloaded_paths.extend(paths);
                }
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            if matches!(
                event,
                WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }
            ) {
                let _ = window
                    .app_handle()
                    .emit_to("main", "neel:window-resized", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_native_tab,
            commands::open_child_tab,
            commands::sync_native_viewport,
            commands::set_tab_muted,
            commands::set_tab_zoom,
            commands::get_tab_scroll,
            commands::save_tab_scroll,
            commands::reload_native_tab,
            commands::close_native_tab,
            commands::sleep_tab,
            commands::wake_tab,
            commands::set_privacy_settings,
            commands::native_capabilities,
            commands::queue_download,
            downloads::download_meta,
            downloads::download_start,
            downloads::download_pause,
            downloads::download_resume,
            downloads::download_cancel,
            downloads::download_discard,
            downloads::pick_download_path,
            commands::find_in_page,
            capture::print_tab_to_pdf,
            capture::capture_tab_screenshot,
            commands::open_downloaded_file,
            commands::reveal_downloaded_file,
            commands::pick_download_folder,
            commands::get_download_folder,
            commands::set_download_folder,
            commands::burn_session,
            commands::get_window_maximized,
            commands::minimize_window,
            commands::toggle_maximize_window,
            commands::close_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Neel Browser desktop application");
}

#[cfg(test)]
mod tests {
    use super::shield::{
        build_child_init_script, host_matches_tracker, is_shield_active_for_host, shield_rules,
        strip_tracking_params,
    };
    use super::state::{PrivacySettings, ViewportRect};
    use super::validation::{
        parse_web_url, sanitize_download_filename, unique_download_path, upgrade_to_https,
        validate_rect, validate_scroll, validate_tab_id,
    };
    use std::collections::HashSet;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn loads_shared_shield_rules() {
        let rules = shield_rules();
        assert!(!rules.tracker_domains.is_empty());
        assert!(!rules.tracking_query_params.is_empty());
        assert!(!rules.cosmetic_ad_selectors.is_empty());
        assert!(host_matches_tracker("www.google-analytics.com"));
        assert!(host_matches_tracker("matomo.example.org"));
        assert!(!host_matches_tracker("example.com"));
    }

    #[test]
    fn checks_shield_disabled_hosts_case_insensitively() {
        let settings = PrivacySettings {
            disabled_hosts: vec!["www.Example.com".to_string()],
            ..PrivacySettings::default()
        };
        assert!(!is_shield_active_for_host(&settings, "example.com"));
        assert!(!is_shield_active_for_host(&settings, "WWW.EXAMPLE.COM"));
        assert!(is_shield_active_for_host(&settings, "other.com"));
    }

    #[test]
    fn init_script_includes_dynamic_privacy_updater() {
        let script =
            build_child_init_script(&PrivacySettings::default(), false, "tab-1", None, false);
        assert!(script.contains("__neelUpdatePrivacy"));
        assert!(script.contains("isShieldActiveForCurrentPage"));
    }

    #[test]
    fn reserves_download_paths() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("neel-dl-test-{}-{}", std::process::id(), unique));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("file.txt"), b"existing").unwrap();

        let mut reserved = HashSet::new();
        let first = unique_download_path(&dir, "file.txt", &reserved);
        assert_eq!(first.file_name().unwrap(), "file (1).txt");
        reserved.insert(first.to_string_lossy().to_string());
        let second = unique_download_path(&dir, "file.txt", &reserved);
        assert_eq!(second.file_name().unwrap(), "file (2).txt");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_tab_ids() {
        assert!(validate_tab_id("tab-1").is_ok());
        assert!(validate_tab_id("tab_a-2").is_ok());
        assert!(validate_tab_id("").is_err());
        assert!(validate_tab_id("../main").is_err());
        assert!(validate_tab_id(&"a".repeat(40)).is_ok());
        assert!(validate_tab_id(&"a".repeat(41)).is_err());
    }

    #[test]
    fn validates_viewport_rects() {
        let valid = ViewportRect {
            x: 10.0,
            y: 84.0,
            width: 640.0,
            height: 480.0,
        };
        assert!(validate_rect(&valid).is_ok());

        let nan = ViewportRect {
            x: f64::NAN,
            ..valid.clone()
        };
        assert!(validate_rect(&nan).is_err());

        let oversized = ViewportRect {
            width: 20_000.0,
            ..valid
        };
        assert!(validate_rect(&oversized).is_err());
    }

    #[test]
    fn validates_scroll_coordinates() {
        assert_eq!(validate_scroll(12.5, 480.0).unwrap(), (12.5, 480.0));
        assert!(validate_scroll(f64::NAN, 0.0).is_err());
        assert!(validate_scroll(0.0, f64::INFINITY).is_err());
        assert!(validate_scroll(-1_000_001.0, 0.0).is_err());
    }

    #[test]
    fn validates_web_urls() {
        assert!(parse_web_url("https://example.com/path?q=1").is_ok());
        assert!(parse_web_url("http://example.com").is_ok());
        assert!(parse_web_url("file:///C:/Windows/win.ini").is_err());
        assert!(parse_web_url("neel://settings").is_err());
        assert!(parse_web_url("https://").is_err());
        assert!(parse_web_url(&format!("https://example.com/{}", "a".repeat(8200))).is_err());
    }

    #[test]
    fn upgrades_http_to_https_without_stale_port() {
        let mut plain = parse_web_url("http://example.com/path").unwrap();
        upgrade_to_https(&mut plain).unwrap();
        assert_eq!(plain.as_str(), "https://example.com/path");

        let mut explicit_port = parse_web_url("http://example.com:80/path").unwrap();
        upgrade_to_https(&mut explicit_port).unwrap();
        assert_eq!(explicit_port.as_str(), "https://example.com/path");

        let mut custom_port = parse_web_url("http://example.com:8080/path").unwrap();
        upgrade_to_https(&mut custom_port).unwrap();
        assert_eq!(custom_port.as_str(), "https://example.com:8080/path");
    }

    #[test]
    fn builds_cookie_headers_from_webview_cookies() {
        use tauri::webview::cookie::Cookie;

        let cookies = vec![Cookie::new("session", "abc"), Cookie::new("theme", "dark")];
        assert_eq!(
            super::downloads::cookie_header_from(&cookies).as_deref(),
            Some("session=abc; theme=dark")
        );
        assert!(super::downloads::cookie_header_from(&[]).is_none());
    }

    #[test]
    fn probe_forwards_cookies_to_the_wire() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let seen_server = Arc::clone(&seen);
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = Vec::new();
            let mut chunk = [0u8; 1024];
            loop {
                let read = stream.read(&mut chunk).unwrap();
                if read == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..read]);
                if buf.windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
            }
            let text = String::from_utf8_lossy(&buf).to_string();
            let cookie = text.lines().find_map(|line| {
                let (name, value) = line.split_once(':')?;
                if name.trim().eq_ignore_ascii_case("cookie") {
                    Some(value.trim().to_string())
                } else {
                    None
                }
            });
            *seen_server.lock().unwrap() = cookie;
            let _ = stream.write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nok",
            );
        });

        let meta = super::downloads::probe_download(
            &format!("http://127.0.0.1:{port}/meta"),
            Some("neel=test"),
            None,
        )
        .unwrap();
        server.join().unwrap();
        assert_eq!(seen.lock().unwrap().as_deref(), Some("neel=test"));
        assert_eq!(meta.content_type, "text/plain");
    }

    #[test]
    fn sanitizes_download_names() {
        assert_eq!(sanitize_download_filename("../../report.pdf"), "report.pdf");
        assert_eq!(sanitize_download_filename("CON.txt"), "neel-CON.txt");
        assert_eq!(sanitize_download_filename("CON .txt"), "neel-CON .txt");
        assert_eq!(sanitize_download_filename("LPT9 .pdf"), "neel-LPT9 .pdf");
        assert_eq!(sanitize_download_filename("   "), "neel-download");
        assert_eq!(sanitize_download_filename(".."), "neel-download");
    }

    #[test]
    fn strips_tracking_parameters() {
        let parsed =
            parse_web_url("https://example.com/a?utm_source=news&id=7&fbclid=xyz").unwrap();
        let stripped = strip_tracking_params(parsed);
        assert_eq!(stripped.as_str(), "https://example.com/a?id=7");
    }

    #[test]
    fn init_script_includes_queue_download_when_intercept_downloads_true() {
        let script =
            build_child_init_script(&PrivacySettings::default(), false, "tab-1", None, true);
        // The prototype override (only injected when intercept_downloads is true)
        // is identified by its unique marker.
        assert!(script.contains("__neelOrigAnchorClick"));
        assert!(script.contains("queue_download"));
    }

    #[test]
    fn init_script_excludes_queue_download_when_intercept_downloads_false() {
        let script =
            build_child_init_script(&PrivacySettings::default(), false, "tab-1", None, false);
        // The prototype override is absent, but the always-on capture-phase link
        // interceptor still references queue_download, so assert on the marker.
        assert!(!script.contains("__neelOrigAnchorClick"));
    }

    #[test]
    fn init_script_always_intercepts_links_for_new_tabs() {
        let script =
            build_child_init_script(&PrivacySettings::default(), false, "tab-1", None, false);
        assert!(script.contains("open_child_tab"));
        assert!(script.contains("addEventListener('click'"));
    }

    #[test]
    fn classifies_dangerous_downloads() {
        use super::downloads::{assess_download_danger, file_extension};

        assert_eq!(file_extension("archive.TAR.GZ"), "gz");
        assert_eq!(file_extension("no-extension"), "");
        assert_eq!(file_extension(".bashrc"), "");

        let executable =
            assess_download_danger("setup.exe", Some("application/octet-stream")).unwrap();
        assert_eq!(executable.level, "dangerous");

        let mime = assess_download_danger(
            "payload.bin",
            Some("application/x-msdownload; charset=binary"),
        )
        .unwrap();
        assert_eq!(mime.level, "dangerous");

        let archive = assess_download_danger("photos.zip", Some("application/zip")).unwrap();
        assert_eq!(archive.level, "warning");

        assert!(assess_download_danger("report.pdf", Some("application/pdf")).is_none());
    }

    #[test]
    fn parses_content_disposition_filenames() {
        use super::downloads::filename_from_content_disposition;

        assert_eq!(
            filename_from_content_disposition("attachment; filename=\"report.pdf\""),
            Some("report.pdf".to_string())
        );
        assert_eq!(
            filename_from_content_disposition("attachment; filename*=UTF-8''my%20file%20name.zip"),
            Some("my file name.zip".to_string())
        );
        assert_eq!(
            filename_from_content_disposition("inline; filename=plain.txt; size=12"),
            Some("plain.txt".to_string())
        );
        assert_eq!(filename_from_content_disposition("attachment"), None);
    }
}
