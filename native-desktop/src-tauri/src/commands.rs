use std::collections::{HashMap, HashSet};
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use serde_json::Value;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Webview, WebviewUrl,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use url::Url;

use crate::shield::{
    build_child_init_script, build_privacy_update_script, host_matches_tracker,
    is_shield_active_for_host, strip_tracking_params,
};
use crate::state::{
    now_millis, NativeDownloadEvent, NativeFindStatsEvent, NativeHttpBlockedEvent,
    NativeNavEvent, NativeOpenTabEvent, NativeTitleEvent, NativeViewportPane, PrivacySettings,
    SharedBrowserState, ViewportRect,
};
use crate::validation::{
    normalize_host, parse_web_url, sanitize_download_filename, unique_download_path,
    upgrade_to_https, validate_rect, validate_scroll, validate_tab_id, validated_download_path,
    webview_label_for_tab,
};

fn is_browser_error_url(url: &Url) -> bool {
    let scheme = url.scheme();
    if scheme == "chrome-error" {
        return true;
    }
    let as_str = url.as_str();
    as_str.starts_with("about:neterror") || as_str.starts_with("edge-error://")
}

/// WebView2 occasionally fails to report `DownloadEvent::Finished` (notably for
/// large files or signed URLs). This polls a started download on disk and emits
/// the terminal `neel:native-download` event once the size stops changing, so
/// the UI never spins forever.
fn spawn_download_watchdog(
    app: AppHandle,
    target: PathBuf,
    download_id: String,
    tab_id: Option<String>,
    file_name: String,
    url: String,
    is_private: bool,
    started_at: u64,
) {
    tauri::async_runtime::spawn_blocking(move || {
        let mut last_size: u64 = 0;
        let mut stable_count = 0u32;
        let mut existed = false;
        let mut completed = false;
        for _ in 0..180 {
            std::thread::sleep(Duration::from_secs(1));
            let meta = std::fs::metadata(&target);
            match meta {
                Ok(m) => {
                    existed = true;
                    let size = m.len();
                    if size == last_size && size > 0 {
                        stable_count += 1;
                    } else {
                        stable_count = 0;
                    }
                    last_size = size;
                    if stable_count >= 3 {
                        completed = true;
                        break;
                    }
                }
                Err(_) => {
                    if existed {
                        completed = true;
                        break;
                    }
                }
            }
        }
        if !existed && !completed {
            return;
        }
        let (status, final_path) = if completed && last_size > 0 {
            ("finished", Some(target.to_string_lossy().to_string()))
        } else {
            ("failed", None)
        };
        let _ = app.emit_to(
            "main",
            "neel:native-download",
            NativeDownloadEvent {
                id: download_id,
                tab_id,
                file_name,
                status: status.to_string(),
                path: final_path,
                url: Some(url),
                is_private,
                started_at: Some(started_at),
                completed_at: Some(now_millis()),
                ..Default::default()
            },
        );
    });
}

fn check_https_port_refused(url: &Url) -> Option<String> {
    let host = url.host_str()?;
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs: Vec<_> = (host, port).to_socket_addrs().ok()?.collect();
    if addrs.is_empty() {
        return None;
    }
    let mut saw_refused = false;
    let mut last_err = String::new();
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_millis(1200)) {
            Ok(_) => return None,
            Err(e) => {
                if e.kind() == ErrorKind::ConnectionRefused {
                    saw_refused = true;
                }
                last_err = e.to_string();
            }
        }
    }
    if saw_refused {
        Some(if last_err.is_empty() {
            "HTTPS port refused the connection.".to_string()
        } else {
            last_err
        })
    } else {
        None
    }
}

/// Shared routing for "open in a new tab" requests, used by both the native
/// `on_new_window` handler (right-click / context menu) and the in-page link
/// interceptor (left-click on `target=_blank` anchors). Emits a
/// `neel:native-open-tab` event that the frontend turns into a real tab.
fn route_popup_request(
    app: &AppHandle,
    state: &SharedBrowserState,
    source_tab_id: &str,
    url: &Url,
    generation: u64,
) {
    let scheme = url.scheme();
    if scheme != "http" && scheme != "https" {
        return;
    }
    let mut blocked = false;
    let mut popup_url = url.clone();
    if let Some(h) = url.host_str() {
        if let Ok(guard) = state.lock() {
            if is_shield_active_for_host(&guard.privacy, h) && host_matches_tracker(h) {
                blocked = true;
            }
            if guard.privacy.https_only && popup_url.scheme() == "http" {
                let _ = upgrade_to_https(&mut popup_url);
            }
        }
    }
    if !blocked {
        let _ = app.emit_to(
            "main",
            "neel:native-open-tab",
            NativeOpenTabEvent {
                url: popup_url.to_string(),
                source_tab_id: source_tab_id.to_string(),
                generation,
            },
        );
    }
}

#[tauri::command]
pub async fn open_child_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    let parsed = parse_web_url(&url)?;
    let generation = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.tab_generations.get(&tab_id).copied().unwrap_or(0)
    };
    route_popup_request(&app, &state, &tab_id, &parsed, generation);
    Ok(())
}

#[tauri::command]
pub async fn open_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
    rect: ViewportRect,
    private_mode: bool,
    muted: Option<bool>,
    generation: Option<u64>,
    allow_http_fallback: Option<bool>,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    let rect = validate_rect(&rect)?;
    let mut parsed = parse_web_url(&url)?;
    let allow_http = allow_http_fallback.unwrap_or(false);

    let (https_only, previous_generation, already_allowed_http) = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        let host_norm = normalize_host(parsed.host_str().unwrap_or_default());
        if allow_http && parsed.scheme() == "http" && !host_norm.is_empty() {
            guard
                .tab_http_allowed_hosts
                .entry(tab_id.clone())
                .or_default()
                .insert(host_norm.clone());
        }
        let allowed = guard
            .tab_http_allowed_hosts
            .get(&tab_id)
            .map(|hosts| hosts.contains(&host_norm))
            .unwrap_or(false);
        (
            guard.privacy.https_only,
            guard.tab_generations.get(&tab_id).copied(),
            allowed,
        )
    };

    if https_only && parsed.scheme() == "http" && !allow_http && !already_allowed_http {
        let original_http_url = parsed.to_string();
        upgrade_to_https(&mut parsed)?;
        let probe_url = parsed.clone();
        let refused_reason =
            tauri::async_runtime::spawn_blocking(move || check_https_port_refused(&probe_url))
                .await
                .ok()
                .flatten();
        if let Some(reason) = refused_reason {
            return Err(format!(
                "NEEL_HTTPS_UPGRADE_FAILED|{}|{}|{}",
                original_http_url, parsed, reason
            ));
        }
    }

    if let (Some(requested), Some(current)) = (generation, previous_generation) {
        if requested < current {
            return Ok(());
        }
    }
    let requested_generation = generation.or(previous_generation).unwrap_or(0);
    let recreate_webview = previous_generation
        .map(|current| current != requested_generation)
        .unwrap_or(false);

    let label = webview_label_for_tab(&tab_id);
    let host = parsed.host_str().unwrap_or_default().to_string();
    let initial_muted = muted.unwrap_or(false);

    let (privacy_snapshot, zoom_level, restore_scroll) = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.tab_labels.insert(tab_id.clone(), label.clone());
        guard
            .tab_generations
            .insert(tab_id.clone(), requested_generation);
        guard.tab_urls.insert(tab_id.clone(), parsed.to_string());
        guard.tab_rects.insert(tab_id.clone(), rect.clone());
        if private_mode {
            guard.tab_private.insert(tab_id.clone());
        } else {
            guard.tab_private.remove(&tab_id);
        }
        if initial_muted {
            guard.muted_tabs.insert(tab_id.clone());
        } else {
            guard.muted_tabs.remove(&tab_id);
        }
        let zoom = *guard.tab_zooms.get(&tab_id).unwrap_or(&1.0);
        (
            guard.privacy.clone(),
            zoom,
            guard.tab_scroll.get(&tab_id).copied(),
        )
    };

    if is_shield_active_for_host(&privacy_snapshot, &host) && privacy_snapshot.strip_tracking_params
    {
        parsed = strip_tracking_params(parsed);
    }

    if let Some(existing) = app.get_webview(&label) {
        if !recreate_webview {
            let _ = existing.set_position(LogicalPosition::new(rect.x, rect.y));
            let _ = existing.set_size(LogicalSize::new(
                rect.width.max(120.0),
                rect.height.max(120.0),
            ));
            let _ = existing.set_zoom(zoom_level);
            let _ = existing.eval(&build_privacy_update_script(&privacy_snapshot));
            let _ = existing.show();
            existing
                .navigate(parsed)
                .map_err(|e| format!("Failed to navigate child webview: {}", e))?;
            return Ok(());
        }
        let _ = existing.close();
        for _ in 0..20 {
            if app.get_webview(&label).is_none() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        if app.get_webview(&label).is_some() {
            return Err("Previous tab view is still closing.".to_string());
        }
    }

    let main_window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let state_for_nav = Arc::clone(&*state);
    let state_for_popup = Arc::clone(&*state);
    let state_for_load = Arc::clone(&*state);
    let state_for_dl = Arc::clone(&*state);
    let generation_for_load = requested_generation;
    let app_for_load = app.clone();
    let app_for_nav = app.clone();
    let app_for_title = app.clone();
    let app_for_popup = app.clone();
    let app_for_dl = app.clone();
    let tab_id_for_nav = tab_id.clone();
    let tab_id_for_load = tab_id.clone();
    let tab_id_for_title = tab_id.clone();
    let tab_id_for_popup = tab_id.clone();

    let init_script = build_child_init_script(
        &privacy_snapshot,
        initial_muted,
        &tab_id,
        restore_scroll,
        !cfg!(target_os = "windows"),
    );

    let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .incognito(private_mode)
        .initialization_script(&init_script)
        .on_navigation(move |nav_url| {
            let scheme = nav_url.scheme();
            if scheme == "about" && nav_url.as_str() == "about:blank" {
                return true;
            }
            if scheme != "http" && scheme != "https" {
                return false;
            }
            if let Ok(guard) = state_for_nav.lock() {
                let nav_host = nav_url.host_str().unwrap_or_default();
                if is_shield_active_for_host(&guard.privacy, nav_host)
                    && host_matches_tracker(nav_host)
                {
                    return false;
                }
                if guard.privacy.https_only && scheme == "http" {
                    let norm_host = normalize_host(nav_host);
                    let allowed_for_tab = guard
                        .tab_http_allowed_hosts
                        .get(&tab_id_for_nav)
                        .map(|hosts| hosts.contains(&norm_host))
                        .unwrap_or(false);
                    if !allowed_for_tab {
                        let gen = guard
                            .tab_generations
                            .get(&tab_id_for_nav)
                            .copied()
                            .unwrap_or(generation_for_load);
                        let _ = app_for_nav.emit_to(
                            "main",
                            "neel:native-http-blocked",
                            NativeHttpBlockedEvent {
                                tab_id: tab_id_for_nav.clone(),
                                url: nav_url.to_string(),
                                generation: gen,
                            },
                        );
                        return false;
                    }
                }
            }
            true
        })
        .on_document_title_changed(move |_wv, title| {
            let clean = title.trim().to_string();
            if !clean.is_empty() {
                let _ = app_for_title.emit_to(
                    "main",
                    "neel:native-title",
                    NativeTitleEvent {
                        tab_id: tab_id_for_title.clone(),
                        title: clean,
                        generation: generation_for_load,
                    },
                );
            }
        })
        .on_new_window(move |url, _features| {
            route_popup_request(
                &app_for_popup,
                &state_for_popup,
                &tab_id_for_popup,
                &url,
                generation_for_load,
            );
            NewWindowResponse::Deny
        })
        .on_download(move |wv, event| {
            let (tab_id, is_private) = {
                if let Ok(guard) = state_for_dl.lock() {
                    guard
                        .tab_labels
                        .iter()
                        .find(|(_, label)| label.as_str() == wv.label())
                        .map(|(tab_id, _)| {
                            (Some(tab_id.clone()), guard.tab_private.contains(tab_id))
                        })
                        .unwrap_or((None, false))
                } else {
                    (None, false)
                }
            };
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let scheme = url.scheme();
                    if scheme == "http" || scheme == "https" {
                        // Cancel WebView2's own transfer and run our managed
                        // download so the UI gets progress, pause/resume and
                        // cancel events.
                        let suggested = destination
                            .file_name()
                            .and_then(|name| name.to_str())
                            .map(|name| name.to_string())
                            .or_else(|| {
                                url.path_segments()
                                    .and_then(|segments| segments.last())
                                    .map(|segment| segment.to_string())
                            })
                            .unwrap_or_else(|| "download".to_string());
                        let url_string = url.to_string();
                        let referer = tab_id.as_ref().and_then(|tab| {
                            state_for_dl
                                .lock()
                                .ok()
                                .and_then(|guard| guard.tab_urls.get(tab).cloned())
                        });
                        let app = app_for_dl.clone();
                        let shared = Arc::clone(&state_for_dl);
                        let tab = tab_id.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = crate::downloads::handle_webview_download(
                                &app,
                                &shared,
                                tab,
                                is_private,
                                &url_string,
                                Some(suggested),
                                referer,
                            );
                        });
                        // Remember the takeover: WebView2 will report the
                        // cancelled transfer as Finished(success=false) and we
                        // must not surface that as a "Failed" download item.
                        if let Ok(mut guard) = state_for_dl.lock() {
                            let now = now_millis();
                            guard
                                .suppressed_webview_downloads
                                .retain(|_, ts| now.saturating_sub(*ts) < 60_000);
                            guard
                                .suppressed_webview_downloads
                                .insert(url.to_string(), now);
                        }
                        return false;
                    }
                    if scheme != "blob" && scheme != "data" {
                        return false;
                    }
                    let suggested = destination
                        .file_name()
                        .and_then(|s| s.to_str())
                        .or_else(|| url.path_segments().and_then(|s| s.last()))
                        .unwrap_or("download");
                    let safe_name = sanitize_download_filename(suggested);
                    let dl_dir = resolve_download_dir(&app_for_dl);
                    let target = {
                        let mut guard = match state_for_dl.lock() {
                            Ok(guard) => guard,
                            Err(_) => return false,
                        };
                        let target = unique_download_path(
                            &dl_dir,
                            &safe_name,
                            &guard.reserved_download_paths,
                        );
                        guard
                            .reserved_download_paths
                            .insert(target.to_string_lossy().to_string());
                        if is_private {
                            guard
                                .private_downloads
                                .insert(target.to_string_lossy().to_string());
                        }
                        target
                    };
                    let mut safe_name = safe_name;
                    if let Some(final_name) = target.file_name().and_then(|s| s.to_str()) {
                        safe_name = final_name.to_string();
                    }
                    let download_id = target.to_string_lossy().to_string();
                    *destination = target.clone();
                    let started_at = now_millis();
                    let _ = app_for_dl.emit_to(
                        "main",
                        "neel:native-download",
                        NativeDownloadEvent {
                            id: download_id.clone(),
                            tab_id: tab_id.clone(),
                            file_name: safe_name.clone(),
                            status: "started".to_string(),
                            path: None,
                            url: Some(url.to_string()),
                            is_private,
                            started_at: Some(started_at),
                            completed_at: None,
                            ..Default::default()
                        },
                    );
                    spawn_download_watchdog(
                        app_for_dl.clone(),
                        target,
                        download_id,
                        tab_id,
                        safe_name,
                        url.to_string(),
                        is_private,
                        started_at,
                    );
                }
                DownloadEvent::Finished { url, path, success } => {
                    if !success {
                        // A cancelled WebView2 transfer of a download we took
                        // over is expected; skip the phantom failure.
                        let suppressed = state_for_dl
                            .lock()
                            .ok()
                            .and_then(|mut guard| guard.suppressed_webview_downloads.remove(&url.to_string()))
                            .is_some();
                        if suppressed {
                            return true;
                        }
                    }
                    let name = sanitize_download_filename(
                        path.as_ref()
                            .and_then(|p| p.file_name())
                            .and_then(|s| s.to_str())
                            .or_else(|| url.path_segments().and_then(|s| s.last()))
                            .unwrap_or("file"),
                    );
                    if is_private {
                        if let Some(ref target) = path {
                            if let Ok(mut guard) = state_for_dl.lock() {
                                guard
                                    .private_downloads
                                    .insert(target.to_string_lossy().to_string());
                            }
                        }
                    }
                    let download_id = path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_else(|| url.to_string());
                    let _ = app_for_dl.emit_to(
                        "main",
                        "neel:native-download",
                        NativeDownloadEvent {
                            id: download_id,
                            tab_id: tab_id.clone(),
                            file_name: name,
                            status: if success {
                                "finished".to_string()
                            } else {
                                "failed".to_string()
                            },
                            path: path.map(|p| p.to_string_lossy().to_string()),
                            url: Some(url.to_string()),
                            is_private,
                            started_at: None,
                            completed_at: Some(now_millis()),
                            ..Default::default()
                        },
                    );
                }
                _ => {}
            }
            true
        })
        .on_page_load(move |wv, payload| {
            let loaded_url = payload.url();
            if loaded_url.as_str() == "about:blank" {
                return;
            }
            if is_browser_error_url(loaded_url) {
                let _ = app_for_load.emit_to(
                    "main",
                    "neel:native-nav",
                    NativeNavEvent {
                        tab_id: tab_id_for_load.clone(),
                        url: loaded_url.to_string(),
                        phase: "error".to_string(),
                        generation: generation_for_load,
                    },
                );
                return;
            }

            if let Ok(mut guard) = state_for_load.lock() {
                if matches!(payload.event(), PageLoadEvent::Started) {
                    guard
                        .tab_urls
                        .insert(tab_id_for_load.clone(), loaded_url.to_string());
                }
                let update_js = build_privacy_update_script(&guard.privacy);
                drop(guard);
                let _ = wv.eval(&update_js);
            }

            let phase = match payload.event() {
                PageLoadEvent::Started => "started",
                PageLoadEvent::Finished => "finished",
            };
            let _ = app_for_load.emit_to(
                "main",
                "neel:native-nav",
                NativeNavEvent {
                    tab_id: tab_id_for_load.clone(),
                    url: loaded_url.to_string(),
                    phase: phase.to_string(),
                    generation: generation_for_load,
                },
            );
        });

    // Route this webview through the user's proxy (Chromium-style switch).
    // Best effort: WebView2 shares one browser process, so the argument is
    // honored only when it reaches the environment first; a restart may be
    // required for it to take effect.
    #[cfg(target_os = "windows")]
    let builder = {
        let proxy = state
            .lock()
            .ok()
            .and_then(|guard| guard.privacy.proxy_url.clone());
        match proxy {
            Some(proxy) => builder.additional_browser_args(&format!("--proxy-server={proxy}")),
            None => builder,
        }
    };

    let child = main_window
        .add_child(
            builder,
            LogicalPosition::new(rect.x, rect.y),
            LogicalSize::new(rect.width.max(120.0), rect.height.max(120.0)),
        )
        .map_err(|e| format!("Failed to create inline child webview: {}", e))?;

    if (zoom_level - 1.0).abs() > f64::EPSILON {
        let _ = child.set_zoom(zoom_level);
    }

    Ok(())
}

#[tauri::command]
pub async fn find_in_page(
    app: AppHandle,
    tab_id: String,
    query: String,
    direction: String,
) -> Result<(), String> {
    let label = webview_label_for_tab(&tab_id);
    let webview = app
        .get_webview(&label)
        .ok_or_else(|| format!("No webview for tab {tab_id}"))?;
    let emit_app = app.clone();
    let emit_tab_id = tab_id.clone();
    let safe_query = serde_json::to_string(&query).map_err(|e| e.to_string())?;
    let direction = match direction.as_str() {
        "next" => "next",
        "prev" => "prev",
        _ => "set",
    };
    // Highlights every match in the page; next/prev cycle through matches and
    // scroll the active one into view. Reports {count, active} back to the UI.
    let script = [
        "(function(){",
        "  const term=",
        &safe_query,
        ";",
        "  const direction='",
        &direction,
        "';",
        "  const state=window.__neelFind||{marks:[],active:-1};",
        "  state.marks.forEach((m)=>{try{if(m.parentNode)m.parentNode.replaceChild(document.createTextNode(m.text),m)}catch{}});",
        "  state.marks=[];",
        "  if(!term){window.__neelFind=state;return JSON.stringify({count:0,active:0});}",
        "  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);",
        "  const nodes=[];let node;",
        "  while((node=walker.nextNode())){",
        "    try{if(node.parentElement&&node.parentElement.matches('script,style,iframe'))continue;}catch{}",
        "    const lv=node.nodeValue.toLowerCase();let i=0;",
        "    while((i=lv.indexOf(term.toLowerCase(),i))>=0){nodes.push({node,idx:i});i+=term.length;}",
        "  }",
        "  if(nodes.length===0){window.__neelFind=state;return JSON.stringify({count:0,active:0});}",
        "  let active=state.active;",
        "  if(direction==='set')active=0;",
        "  else if(direction==='next')active=(active+1)%nodes.length;",
        "  else active=(active-1+nodes.length)%nodes.length;",
        "  const marks=[];const frag=document.createDocumentFragment();",
        "  nodes.forEach((m,i)=>{",
        "    const text=m.node.nodeValue;",
        "    const before=text.slice(0,m.idx);",
        "    const word=text.slice(m.idx,m.idx+term.length);",
        "    const after=text.slice(m.idx+term.length);",
        "    const mark=document.createElement('mark');",
        "    mark.className='neel-find-mark';",
        "    mark.style.background=i===active?'#f59e0b':'#fde68a';",
        "    mark.style.padding='0 1px';",
        "    mark.textContent=word;",
        "    const parent=m.node.parentNode;",
        "    if(before)frag.appendChild(document.createTextNode(before));",
        "    frag.appendChild(mark);",
        "    if(after)frag.appendChild(document.createTextNode(after));",
        "    parent.replaceChild(frag,m.node);",
        "    marks.push({node:mark,text:word});",
        "  });",
        "  const activeMark=marks[active];",
        "  try{activeMark.scrollIntoView({block:'center',inline:'nearest'})}catch{}",
        "  window.__neelFind={marks,active};",
        "  return JSON.stringify({count:nodes.length,active:active<nodes.length?active+1:0});",
        "})();",
    ]
    .concat();
    webview
        .eval_with_callback(script, move |result| {
            let (count, active) = parse_find_stats(&result);
            let _ = emit_app.emit_to(
                "main",
                "neel:find-stats",
                NativeFindStatsEvent {
                    tab_id: emit_tab_id.clone(),
                    count,
                    active,
                },
            );
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn parse_find_stats(result: &str) -> (u32, u32) {
    let value: Value = serde_json::from_str(result).unwrap_or(Value::Null);
    // WebView2 re-serializes the script's return value as JSON, so when the
    // script returns JSON.stringify({...}) we end up double-encoded. Unwrap one
    // layer if the first parse yielded a string.
    let value = if value.is_string() {
        serde_json::from_str(value.as_str().unwrap_or_default()).unwrap_or(Value::Null)
    } else {
        value
    };
    let count = value
        .get("count")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let active = value
        .get("active")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    (count, active)
}

#[tauri::command]
pub async fn sync_native_viewport(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    panes: Vec<NativeViewportPane>,
    visible: bool,
) -> Result<(), String> {
    if panes.len() > 64 {
        return Err("Too many visible browser panes.".to_string());
    }
    for pane in &panes {
        validate_tab_id(&pane.tab_id)?;
        validate_rect(&pane.rect)?;
    }

    let labels: Vec<(String, String)> = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.visible_panes = panes.clone();
        guard.viewport_visible = visible;
        for pane in &panes {
            guard
                .tab_rects
                .insert(pane.tab_id.clone(), pane.rect.clone());
        }
        guard
            .tab_labels
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    };

    let pane_map: HashMap<&str, &ViewportRect> =
        panes.iter().map(|p| (p.tab_id.as_str(), &p.rect)).collect();

    for (tab_id, label) in labels {
        if let Some(wv) = app.get_webview(&label) {
            if visible {
                if let Some(rect) = pane_map.get(tab_id.as_str()) {
                    let _ = wv.set_position(LogicalPosition::new(rect.x, rect.y));
                    let _ = wv.set_size(LogicalSize::new(
                        rect.width.max(120.0),
                        rect.height.max(120.0),
                    ));
                    let _ = wv.show();
                    continue;
                }
            }
            let _ = wv.hide();
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn set_tab_muted(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    muted: bool,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    if let Ok(mut guard) = state.lock() {
        if muted {
            guard.muted_tabs.insert(tab_id.clone());
        } else {
            guard.muted_tabs.remove(&tab_id);
        }
    }
    let label = webview_label_for_tab(&tab_id);
    if let Some(wv) = app.get_webview(&label) {
        let js = format!(
            "if (typeof window.__neelSetMuted === 'function') window.__neelSetMuted({});",
            if muted { "true" } else { "false" }
        );
        let _ = wv.eval(&js);
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCapabilities {
    /// Whether the platform emits native download events (WebView2/Windows only).
    pub downloads: bool,
    /// Whether per-tab zoom is honored by the platform WebView.
    pub zoom: bool,
    /// Whether private/incognito child WebViews are supported.
    pub incognito: bool,
    /// Whether multiple child WebViews can be embedded (Tauri `unstable`).
    pub child_webviews: bool,
}

#[tauri::command]
pub fn native_capabilities() -> NativeCapabilities {
    // All features are provided cross-platform: downloads via native events on
    // Windows and an in-page interceptor elsewhere, zoom via a CSS fallback, and
    // incognito child WebViews on every engine.
    NativeCapabilities {
        downloads: true,
        zoom: true,
        incognito: true,
        child_webviews: true,
    }
}

#[tauri::command]
pub async fn queue_download(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
    file_name: Option<String>,
) -> Result<(), String> {
    let parsed = parse_web_url(&url)?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http/https downloads are supported.".to_string());
    }

    let (is_private, referer) = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        (
            guard.tab_private.contains(&tab_id),
            guard.tab_urls.get(&tab_id).cloned(),
        )
    };

    let shared = Arc::clone(&*state);
    tauri::async_runtime::spawn_blocking(move || {
        let _ = crate::downloads::handle_webview_download(
            &app,
            &shared,
            Some(tab_id),
            is_private,
            &url,
            file_name,
            referer,
        );
    });

    Ok(())
}

#[tauri::command]
pub async fn set_tab_zoom(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    zoom: f64,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    if !zoom.is_finite() {
        return Err("Zoom level must be a finite number.".to_string());
    }
    let clamped = zoom.clamp(0.5, 2.5);
    if let Ok(mut guard) = state.lock() {
        guard.tab_zooms.insert(tab_id.clone(), clamped);
    }
    let label = webview_label_for_tab(&tab_id);
    if let Some(wv) = app.get_webview(&label) {
        // Zoom is cosmetic and not honored by every engine (e.g. WebKitGTK).
        // Apply a CSS zoom fallback so it works on all platforms, and treat the
        // native call as best-effort so a missing capability never breaks the tab.
        let _ = wv.eval(&format!(
            "try{{document.documentElement.style.zoom='{}';}}catch(_e){{}}",
            clamped
        ));
        if let Err(err) = wv.set_zoom(clamped) {
            eprintln!(
                "[Neel Native] set_zoom not supported for tab {}: {}",
                tab_id, err
            );
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_window_maximized(app: AppHandle) -> Result<bool, String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .is_maximized()
        .map_err(|e| format!("Unable to read window state: {}", e))
}

#[tauri::command]
pub fn minimize_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .minimize()
        .map_err(|e| format!("Unable to minimize window: {}", e))
}

#[tauri::command]
pub fn toggle_maximize_window(app: AppHandle) -> Result<bool, String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    if window
        .is_maximized()
        .map_err(|e| format!("Unable to read window state: {}", e))?
    {
        window
            .unmaximize()
            .map_err(|e| format!("Unable to restore window: {}", e))?;
        Ok(false)
    } else {
        window
            .maximize()
            .map_err(|e| format!("Unable to maximize window: {}", e))?;
        Ok(true)
    }
}

#[tauri::command]
pub fn close_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .close()
        .map_err(|e| format!("Unable to close window: {}", e))
}

#[tauri::command]
pub async fn get_tab_scroll(
    webview: Webview,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
) -> Result<Option<(f64, f64)>, String> {
    validate_tab_id(&tab_id)?;
    if webview.label() != webview_label_for_tab(&tab_id) {
        return Err("Scroll state does not belong to this tab.".to_string());
    }
    let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
    Ok(guard.tab_scroll.get(&tab_id).copied())
}

#[tauri::command]
pub async fn save_tab_scroll(
    webview: Webview,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    if webview.label() != webview_label_for_tab(&tab_id) {
        return Err("Scroll state does not belong to this tab.".to_string());
    }
    let scroll = validate_scroll(x, y)?;
    if let Ok(mut guard) = state.lock() {
        guard.tab_scroll.insert(tab_id, scroll);
    }
    Ok(())
}

#[tauri::command]
pub async fn reload_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    generation: Option<u64>,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;

    let (url, rect, private_mode, muted, next_generation, allow_http) = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        let url = guard
            .tab_urls
            .get(&tab_id)
            .cloned()
            .ok_or_else(|| "No URL is stored for this tab.".to_string())?;
        let rect = guard
            .tab_rects
            .get(&tab_id)
            .cloned()
            .unwrap_or(ViewportRect {
                x: 0.0,
                y: 84.0,
                width: 960.0,
                height: 600.0,
            });
        let current_generation = guard.tab_generations.get(&tab_id).copied().unwrap_or(0);
        let parsed = Url::parse(&url).ok();
        let allow_http = parsed
            .as_ref()
            .and_then(|u| u.host_str())
            .map(|h| {
                let norm = normalize_host(h);
                guard
                    .tab_http_allowed_hosts
                    .get(&tab_id)
                    .map(|hosts| hosts.contains(&norm))
                    .unwrap_or(false)
            })
            .unwrap_or(false);
        (
            url,
            rect,
            guard.tab_private.contains(&tab_id),
            guard.muted_tabs.contains(&tab_id),
            generation.unwrap_or_else(|| current_generation.saturating_add(1)),
            allow_http,
        )
    };

    close_native_tab_inner(app.clone(), state.clone(), tab_id.clone(), true).await?;
    open_native_tab(
        app,
        state,
        tab_id,
        url,
        rect,
        private_mode,
        Some(muted),
        Some(next_generation),
        Some(allow_http),
    )
    .await
}

async fn close_native_tab_inner(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    preserve_scroll: bool,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    let label = webview_label_for_tab(&tab_id);
    if let Ok(mut guard) = state.lock() {
        guard.tab_labels.remove(&tab_id);
        guard.visible_panes.retain(|p| p.tab_id != tab_id);
        if !preserve_scroll {
            guard.muted_tabs.remove(&tab_id);
            guard.tab_zooms.remove(&tab_id);
            guard.tab_scroll.remove(&tab_id);
            guard.tab_urls.remove(&tab_id);
            guard.tab_generations.remove(&tab_id);
            guard.tab_private.remove(&tab_id);
            guard.tab_rects.remove(&tab_id);
            guard.tab_http_allowed_hosts.remove(&tab_id);
        }
    }
    if let Some(wv) = app.get_webview(&label) {
        let _ = wv.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn close_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
) -> Result<(), String> {
    close_native_tab_inner(app, state, tab_id, false).await
}

#[tauri::command]
pub async fn sleep_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
) -> Result<(), String> {
    close_native_tab_inner(app, state, tab_id, true).await
}

#[tauri::command]
pub async fn wake_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
    rect: ViewportRect,
    private_mode: bool,
    muted: Option<bool>,
    generation: Option<u64>,
    allow_http_fallback: Option<bool>,
) -> Result<(), String> {
    let (next_generation, already_allowed) = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        let gen = generation.unwrap_or_else(|| {
            guard
                .tab_generations
                .get(&tab_id)
                .copied()
                .unwrap_or(0)
                .saturating_add(1)
        });
        let allowed = Url::parse(&url)
            .ok()
            .and_then(|u| u.host_str().map(normalize_host))
            .and_then(|h| {
                guard
                    .tab_http_allowed_hosts
                    .get(&tab_id)
                    .map(|set| set.contains(&h))
            })
            .unwrap_or(false);
        (gen, allowed)
    };
    open_native_tab(
        app,
        state,
        tab_id,
        url,
        rect,
        private_mode,
        muted,
        Some(next_generation),
        Some(allow_http_fallback.unwrap_or(already_allowed)),
    )
    .await
}

#[tauri::command]
pub async fn set_privacy_settings(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    settings: PrivacySettings,
) -> Result<(), String> {
    if settings.disabled_hosts.len() > 500 {
        return Err("Too many disabled hosts.".to_string());
    }
    let dedup: HashSet<String> = settings
        .disabled_hosts
        .into_iter()
        .map(|h| h.trim().to_ascii_lowercase())
        .filter(|h| !h.is_empty())
        .map(|h| {
            if h.len() > 253
                || !h
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
            {
                Err("Invalid disabled hostname.".to_string())
            } else {
                Ok(h)
            }
        })
        .collect::<Result<HashSet<String>, String>>()?;

    let proxy_url = match settings.proxy_url.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(raw) => {
            if raw.len() > 512 {
                return Err("Proxy URL is too long.".to_string());
            }
            let allowed = ["http://", "https://", "socks4://", "socks5://", "socks5h://"];
            if !allowed.iter().any(|scheme| raw.starts_with(scheme)) {
                return Err(
                    "Unsupported proxy scheme. Use http, https, socks4 or socks5.".to_string(),
                );
            }
            Some(raw.to_string())
        }
    };

    let (snapshot, labels): (PrivacySettings, Vec<String>) = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.privacy = PrivacySettings {
            shield_enabled: settings.shield_enabled,
            https_only: settings.https_only,
            cosmetic_blocking: settings.cosmetic_blocking,
            strip_tracking_params: settings.strip_tracking_params,
            low_bandwidth: settings.low_bandwidth,
            disabled_hosts: dedup.into_iter().collect(),
            block_dangerous_downloads: settings.block_dangerous_downloads,
            ask_where_to_save: settings.ask_where_to_save,
            proxy_url,
            block_canvas_fingerprint: settings.block_canvas_fingerprint,
            block_audio_fingerprint: settings.block_audio_fingerprint,
            block_webrtc_local_ip: settings.block_webrtc_local_ip,
        };
        (
            guard.privacy.clone(),
            guard.tab_labels.values().cloned().collect(),
        )
    };

    let update_js = build_privacy_update_script(&snapshot);
    for label in labels {
        if let Some(wv) = app.get_webview(&label) {
            let _ = wv.eval(&update_js);
        }
    }

    Ok(())
}

/// Resolve the folder downloads are saved to: the user-chosen folder if set,
/// otherwise the system Downloads folder.
pub(crate) fn resolve_download_dir(app: &AppHandle) -> PathBuf {
    if let Ok(guard) = app.state::<SharedBrowserState>().lock() {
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

#[tauri::command]
pub fn get_download_folder(app: AppHandle) -> String {
    resolve_download_dir(&app).to_string_lossy().to_string()
}

#[tauri::command]
pub fn set_download_folder(
    _app: AppHandle,
    state: State<'_, SharedBrowserState>,
    path: String,
) -> Result<(), String> {
    let candidate = PathBuf::from(&path);
    if !candidate.is_dir() {
        return Err("That folder no longer exists.".to_string());
    }
    let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
    guard.download_dir = Some(path);
    Ok(())
}

/// Open a native folder picker (remembering the current download folder) and
/// persist the selection. Returns the chosen folder, or `None` if cancelled.
#[tauri::command]
pub async fn pick_download_folder(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
) -> Result<Option<String>, String> {
    let current = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.download_dir.clone()
    };
    let start_dir = current
        .map(PathBuf::from)
        .unwrap_or_else(|| resolve_download_dir(&app));

    let picked = app
        .dialog()
        .file()
        .set_title("Choose download folder")
        .set_directory(&start_dir)
        .blocking_pick_folder();

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|e| format!("Could not read the selected folder: {e}"))?;
    if !path.is_dir() {
        return Err("The selected path is not a folder.".to_string());
    }
    let path_str = path.to_string_lossy().to_string();
    {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.download_dir = Some(path_str.clone());
    }
    Ok(Some(path_str))
}

#[tauri::command]
pub fn open_downloaded_file(app: AppHandle, path: String) -> Result<(), String> {
    let target = validated_download_path(&app, &path)?;
    let path_str = target.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        let rc = shell_execute(&path_str, None);
        if rc > 32 {
            return Ok(());
        }
        return Err(format!(
            "Could not open the downloaded file (ShellExecute code {rc})."
        ));
    }
    #[cfg(not(windows))]
    {
        app.opener()
            .open_path(path_str, None::<&str>)
            .map_err(|error| format!("Could not open the downloaded file: {error}"))
    }
}

#[cfg(windows)]
fn shell_execute(file: &str, verb: Option<&str>) -> usize {
    use std::os::windows::ffi::OsStrExt;
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut std::ffi::c_void,
            verb: *const u16,
            file: *const u16,
            params: *const u16,
            dir: *const u16,
            show: i32,
        ) -> usize;
    }
    let to_wide = |s: &str| -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };
    let file_w = to_wide(file);
    let verb_w = verb.map(to_wide);
    let verb_ptr = verb_w
        .as_ref()
        .map(|v| v.as_ptr())
        .unwrap_or(std::ptr::null());
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb_ptr,
            file_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    }
}

#[tauri::command]
pub fn reveal_downloaded_file(app: AppHandle, path: String) -> Result<(), String> {
    let target = validated_download_path(&app, &path)?;
    app.opener()
        .reveal_item_in_dir(&target)
        .map_err(|error| format!("Could not reveal the downloaded file: {error}"))
}

#[tauri::command]
pub async fn burn_session(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
) -> Result<(), String> {
    let (labels, private_downloads): (Vec<String>, Vec<PathBuf>) = {
        let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        guard.visible_panes.clear();
        guard.viewport_visible = false;
        guard.muted_tabs.clear();
        guard.tab_zooms.clear();
        guard.tab_scroll.clear();
        guard.tab_urls.clear();
        guard.tab_generations.clear();
        guard.tab_private.clear();
        guard.tab_rects.clear();
        guard.tab_http_allowed_hosts.clear();
        guard.reserved_download_paths.clear();
        guard.privacy = PrivacySettings::default();
        let downloads = guard.private_downloads.drain().map(PathBuf::from).collect();
        (
            guard.tab_labels.drain().map(|(_, label)| label).collect(),
            downloads,
        )
    };

    let mut errors: Vec<String> = Vec::new();

    for label in labels {
        if let Some(wv) = app.get_webview(&label) {
            if let Err(e) = wv.clear_all_browsing_data() {
                errors.push(format!("{}: data clear failed ({})", label, e));
            }
            if let Err(e) = wv.close() {
                errors.push(format!("{}: close failed ({})", label, e));
            }
        }
    }

    if let Some(main_wv) = app.get_webview("main") {
        if let Err(e) = main_wv.clear_all_browsing_data() {
            errors.push(format!("main: data clear failed ({})", e));
        }
    } else if let Some(main_win) = app.get_webview_window("main") {
        if let Err(e) = main_win.clear_all_browsing_data() {
            errors.push(format!("main: data clear failed ({})", e));
        }
    }

    for path in private_downloads {
        match std::fs::remove_file(&path) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => errors.push(format!(
                "private download: could not remove {} ({})",
                path.to_string_lossy(),
                e
            )),
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "Session burn completed with errors: {}",
            errors.join("; ")
        ))
    }
}
