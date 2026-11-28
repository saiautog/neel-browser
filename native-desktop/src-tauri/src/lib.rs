use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Webview, WebviewUrl,
    WindowEvent,
};
use url::Url;

const TRACKER_DOMAINS: &[&str] = &[
    // Analytics & Telemetry
    "google-analytics.com",
    "googletagmanager.com",
    "analytics.google.com",
    "connect.facebook.net",
    "pixel.facebook.com",
    "hotjar.com",
    "segment.io",
    "segment.com",
    "mixpanel.com",
    "amplitude.com",
    "scorecardresearch.com",
    "quantserve.com",
    "clarity.ms",
    "fullstory.com",
    "newrelic.com",
    "nr-data.net",
    "analytics.tiktok.com",
    "bat.bing.com",
    "chartbeat.com",
    "optimizely.com",
    "heapanalytics.com",
    "hubspot.com",
    "hs-analytics.net",
    "matomo.cloud",
    "plausible.io",
    "mouseflow.com",
    "crazyegg.com",
    "luckyorange.com",
    "sentry.io",
    "datadoghq.com",
    // Ad Networks & Programmatic Exchanges
    "doubleclick.net",
    "googlesyndication.com",
    "pagead2.googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "adnxs.com",
    "pubmatic.com",
    "rubiconproject.com",
    "openx.net",
    "casalemedia.com",
    "criteo.com",
    "criteo.net",
    "taboola.com",
    "outbrain.com",
    "revcontent.com",
    "mgid.com",
    "zergnet.com",
    "amazon-adsystem.com",
    "ads.yahoo.com",
    "advertising.com",
    "media.net",
    "sharethrough.com",
    "triplelift.com",
    "smartadserver.com",
    "bidswitch.net",
    "adsrvr.org",
    "demdex.net",
    "krxd.net",
    "bluekai.com",
    "moatads.com",
    "doubleverify.com",
    "adsafeprotected.com",
    "ads-twitter.com",
    "ads.linkedin.com",
    "ads.pinterest.com",
    "snap.licdn.com",
    "px.ads.linkedin.com",
    "ct.pinterest.com",
    "tr.snapchat.com",
    "popads.net",
    "propellerads.com",
    "adsterra.com",
    "exoclick.com",
    "juicyads.com",
    // Fingerprinting & Identity Brokers
    "fpjs.io",
    "fingerprint.com",
    "liveramp.com",
    "id5-sync.com",
    "crwdcntrl.net",
];

const TRACKING_QUERY_PARAMS: &[&str] = &[
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "fbclid",
    "gclid",
    "gbraid",
    "wbraid",
    "dclid",
    "msclkid",
    "mc_cid",
    "mc_eid",
    "igshid",
    "yclid",
    "_hsenc",
    "_hsmi",
    "mkt_tok",
    "vero_id",
    "s_cid",
    "ref_src",
    "ref_url",
    "si",
];

const COSMETIC_AD_SELECTORS: &[&str] = &[
    "ins.adsbygoogle",
    "amp-ad",
    "amp-embed",
    "amp-sticky-ad",
    "[id^=\"div-gpt-ad\"]",
    "[id^=\"google_ads_iframe\"]",
    "[id^=\"google_ads_\"]",
    "[id^=\"taboola-\"]",
    "[data-ad-slot]",
    "[data-ad-client]",
    "[data-ad-unit]",
    "[data-google-query-id]",
    "[data-ad-region]",
    "[aria-label=\"Advertisement\"]",
    "[aria-label=\"Sponsored\"]",
    ".adsbygoogle",
    ".ad-banner",
    ".ad-container",
    ".ad-wrapper",
    ".ad-slot",
    ".ad-unit",
    ".ad-box",
    ".ad-leaderboard",
    ".ad-sidebar",
    ".ad-placeholder",
    ".advertisement",
    ".sponsored-content",
    ".sponsored-post",
    ".sponsored-card",
    ".promoted-link",
    ".taboola-widget",
    ".OUTBRAIN",
    "#ad-banner",
    "#ad-header",
    "#ad-footer",
    "#ad-sidebar",
    "#ad_banner",
    "#ad_container",
    "#google_ads_frame",
    "#taboola-below-article-thumbnails",
    "ytd-ad-slot-renderer",
    "ytd-promoted-sparkles-web-renderer",
    "ytd-display-ad-renderer",
    "ytd-in-feed-ad-layout-renderer",
    "ytd-banner-promo-renderer",
    "ytd-action-companion-ad-renderer",
    ".ytp-ad-module",
    ".ytp-ad-overlay-container",
    ".ytp-ad-text-overlay",
    "#player-ads",
    "#masthead-ad",
];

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
struct NativeNavEvent {
    tab_id: String,
    url: String,
    phase: String,
    generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeTitleEvent {
    tab_id: String,
    title: String,
    generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOpenTabEvent {
    url: String,
    source_tab_id: String,
    generation: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeDownloadEvent {
    file_name: String,
    status: String,
    path: Option<String>,
}

#[derive(Default)]
struct BrowserState {
    visible_panes: Vec<NativeViewportPane>,
    viewport_visible: bool,
    tab_labels: HashMap<String, String>,
    tab_generations: HashMap<String, u64>,
    tab_urls: HashMap<String, String>,
    tab_private: HashSet<String>,
    tab_rects: HashMap<String, ViewportRect>,
    private_downloads: HashSet<String>,
    reserved_download_paths: HashSet<String>,
    muted_tabs: HashSet<String>,
    tab_zooms: HashMap<String, f64>,
    tab_scroll: HashMap<String, (f64, f64)>,
    privacy: PrivacySettings,
}

type SharedBrowserState = Arc<Mutex<BrowserState>>;

fn webview_label_for_tab(tab_id: &str) -> String {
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

fn host_matches_tracker(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    TRACKER_DOMAINS
        .iter()
        .any(|domain| lower == *domain || lower.ends_with(&format!(".{}", domain)))
}

fn validate_tab_id(tab_id: &str) -> Result<(), String> {
    if tab_id.is_empty() || tab_id.len() > 40 {
        return Err("Invalid tab identifier.".to_string());
    }
    if !tab_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Tab identifiers may only contain letters, numbers, hyphens, and underscores.".to_string());
    }
    Ok(())
}

fn validate_rect(rect: &ViewportRect) -> Result<ViewportRect, String> {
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

fn validate_scroll(x: f64, y: f64) -> Result<(f64, f64), String> {
    if !x.is_finite() || !y.is_finite() {
        return Err("Scroll coordinates must be finite numbers.".to_string());
    }
    if !(-1_000_000.0..=1_000_000.0).contains(&x) || !(-1_000_000.0..=1_000_000.0).contains(&y) {
        return Err("Scroll coordinates are out of range.".to_string());
    }
    Ok((x, y))
}

fn parse_web_url(raw: &str) -> Result<Url, String> {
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

fn upgrade_to_https(parsed: &mut Url) -> Result<(), String> {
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

fn is_shield_active_for_host(privacy: &PrivacySettings, host: &str) -> bool {
    if !privacy.shield_enabled {
        return false;
    }
    let normalized = host.to_ascii_lowercase();
    let stripped = normalized.strip_prefix("www.").unwrap_or(&normalized);
    !privacy.disabled_hosts.iter().any(|h| {
        let lower = h.to_ascii_lowercase();
        let h_stripped = lower.strip_prefix("www.").unwrap_or(&lower);
        h_stripped == stripped
    })
}

fn strip_tracking_params(mut parsed: Url) -> Url {
    let pairs: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(k, _)| {
            let lower = k.to_ascii_lowercase();
            !lower.starts_with("utm_") && !TRACKING_QUERY_PARAMS.contains(&lower.as_str())
        })
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();

    if pairs.is_empty() {
        parsed.set_query(None);
    } else {
        let mut serializer = parsed.query_pairs_mut();
        serializer.clear();
        for (k, v) in pairs {
            serializer.append_pair(&k, &v);
        }
    }
    parsed
}

fn sanitize_download_filename(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("download")
        .trim();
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
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7",
        "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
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

fn unique_download_path(
    dir: &std::path::Path,
    safe_name: &str,
    reserved: &HashSet<String>,
) -> PathBuf {
    let is_available = |path: &PathBuf| {
        !path.exists() && !reserved.contains(&path.to_string_lossy().to_string())
    };
    let candidate = dir.join(safe_name);
    if is_available(&candidate) {
        return candidate;
    }
    let path = std::path::Path::new(safe_name);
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

fn build_child_init_script(
    shield_active: bool,
    cosmetic_blocking: bool,
    low_bandwidth: bool,
    initial_muted: bool,
    tab_id: &str,
    restore_scroll: Option<(f64, f64)>,
) -> String {
    let domains_json = if shield_active {
        serde_json::to_string(TRACKER_DOMAINS).unwrap_or_else(|_| "[]".to_string())
    } else {
        "[]".to_string()
    };

    let mut css_parts: Vec<String> = Vec::new();
    if shield_active && cosmetic_blocking {
        css_parts.push(format!(
            "{} {{ display: none !important; visibility: hidden !important; height: 0 !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }}",
            COSMETIC_AD_SELECTORS.join(", ")
        ));
    }
    if low_bandwidth {
        css_parts.push(
            "img, picture, video, audio, source, canvas, svg, iframe { display: none !important; }".to_string(),
        );
    }
    let cosmetic_css = css_parts.join("\n");
    let cosmetic_css_json =
        serde_json::to_string(&cosmetic_css).unwrap_or_else(|_| "\"\"".to_string());
    let muted_literal = if initial_muted { "true" } else { "false" };
    let tab_id_json = serde_json::to_string(tab_id).unwrap_or_else(|_| "\"\"".to_string());
    let restore_scroll_json =
        serde_json::to_string(&restore_scroll).unwrap_or_else(|_| "null".to_string());

    format!(
        r#"(function () {{
  if (window.__neelRuntimeInstalled) return;
  window.__neelRuntimeInstalled = true;

  // Preserve scroll position across native tab sleep/wake cycles.
  var __neelTabId = {tab_id_json};
  var __neelRestoreScroll = {restore_scroll_json};

  var __neelApplyScroll = function (position) {{
    try {{
      if (!Array.isArray(position)) return;
      window.scrollTo(position[0], position[1]);
    }} catch (_e) {{}}
  }};
  try {{
    if (Array.isArray(__neelRestoreScroll)) {{
      if (document.readyState === 'loading') {{
        document.addEventListener('DOMContentLoaded', function () {{
          __neelApplyScroll(__neelRestoreScroll);
        }}, {{ once: true }});
      }} else {{
        __neelApplyScroll(__neelRestoreScroll);
      }}
      window.setTimeout(function () {{ __neelApplyScroll(__neelRestoreScroll); }}, 300);
      window.setTimeout(function () {{ __neelApplyScroll(__neelRestoreScroll); }}, 1200);
    }}
    var __neelInternals = window.__TAURI_INTERNALS__;
    if (__neelInternals && typeof __neelInternals.invoke === 'function') {{
      __neelInternals.invoke('get_tab_scroll', {{ tabId: __neelTabId }}).then(function (position) {{
        __neelApplyScroll(position);
        window.setTimeout(function () {{ __neelApplyScroll(position); }}, 300);
      }}).catch(function () {{}});
    }}
  }} catch (_e) {{}}

  try {{
    var __neelScrollTimer = 0;
    var __neelSaveScroll = function () {{
      try {{
        var internals = window.__TAURI_INTERNALS__;
        if (!internals || typeof internals.invoke !== 'function') return;
        internals.invoke('save_tab_scroll', {{
          tabId: __neelTabId,
          x: window.scrollX || window.pageXOffset || 0,
          y: window.scrollY || window.pageYOffset || 0
        }});
      }} catch (_e) {{}}
    }};
    window.addEventListener('scroll', function () {{
      if (__neelScrollTimer) return;
      __neelScrollTimer = window.setTimeout(function () {{
        __neelScrollTimer = 0;
        __neelSaveScroll();
      }}, 200);
    }}, {{ passive: true }});
    window.addEventListener('pagehide', __neelSaveScroll);
  }} catch (_e) {{}}

  // 1. Native Per-Tab Audio Muting Controller
  var __neelMuted = {muted_literal};
  var __neelAudioContexts = [];

  function __neelApplyMuteToMedia(root) {{
    try {{
      var nodes = (root || document).querySelectorAll('audio, video');
      for (var i = 0; i < nodes.length; i++) {{
        nodes[i].muted = __neelMuted;
      }}
    }} catch (_e) {{}}
  }}

  window.__neelSetMuted = function (flag) {{
    __neelMuted = Boolean(flag);
    __neelApplyMuteToMedia(document);
    for (var i = 0; i < __neelAudioContexts.length; i++) {{
      try {{
        var ctx = __neelAudioContexts[i];
        if (__neelMuted && ctx.state === 'running') ctx.suspend();
        else if (!__neelMuted && ctx.state === 'suspended') ctx.resume();
      }} catch (_e) {{}}
    }}
  }};

  // Track Web Audio API contexts so tab mute also silences canvas/WebAudio apps
  try {{
    var NativeAC = window.AudioContext || window.webkitAudioContext;
    if (typeof NativeAC === 'function') {{
      var WrappedAC = function (options) {{
        var ctx = options !== undefined ? new NativeAC(options) : new NativeAC();
        __neelAudioContexts.push(ctx);
        if (__neelMuted) {{
          try {{ ctx.suspend(); }} catch (_e) {{}}
        }}
        return ctx;
      }};
      WrappedAC.prototype = NativeAC.prototype;
      if (window.AudioContext) window.AudioContext = WrappedAC;
      if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC;
    }}
  }} catch (_e) {{}}

  document.addEventListener('play', function (e) {{
    if (!__neelMuted) return;
    var t = e.target;
    if (t && (t.tagName === 'AUDIO' || t.tagName === 'VIDEO')) {{
      t.muted = true;
    }}
  }}, true);

  if (__neelMuted) {{
    if (document.readyState === 'loading') {{
      document.addEventListener('DOMContentLoaded', function () {{ __neelApplyMuteToMedia(document); }}, {{ once: true }});
    }} else {{
      __neelApplyMuteToMedia(document);
    }}
  }}

  // 2. Native Neel Shield (Tracker & Ad Blocker)
  var TRACKERS = {domains_json};
  var SHIELD_ACTIVE = TRACKERS.length > 0;

  function isTracker(raw) {{
    if (!SHIELD_ACTIVE || !raw || typeof raw !== 'string') return false;
    try {{
      var u = new URL(raw, window.location.href);
      var h = u.hostname.toLowerCase();
      for (var i = 0; i < TRACKERS.length; i++) {{
        var d = TRACKERS[i];
        if (h === d || h.endsWith('.' + d)) return true;
      }}
      if (u.pathname.indexOf('/pagead/') !== -1 || u.pathname.indexOf('/aclk') === 0) return true;
    }} catch (_e) {{}}
    return false;
  }}

  if (SHIELD_ACTIVE && typeof window.fetch === 'function') {{
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {{
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (isTracker(url)) {{
        return Promise.resolve(new Response('', {{ status: 204, statusText: 'Blocked by Neel Shield' }}));
      }}
      return origFetch(input, init);
    }};
  }}

  if (SHIELD_ACTIVE && window.XMLHttpRequest && window.XMLHttpRequest.prototype) {{
    var origOpen = window.XMLHttpRequest.prototype.open;
    var origSend = window.XMLHttpRequest.prototype.send;
    window.XMLHttpRequest.prototype.open = function (method, url) {{
      this.__neelBlocked = isTracker(String(url || ''));
      return origOpen.apply(this, arguments);
    }};
    window.XMLHttpRequest.prototype.send = function () {{
      if (this.__neelBlocked) {{
        try {{ this.abort(); }} catch (_e) {{}}
        return;
      }}
      return origSend.apply(this, arguments);
    }};
  }}

  if (SHIELD_ACTIVE && navigator && typeof navigator.sendBeacon === 'function') {{
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {{
      if (isTracker(String(url || ''))) return true;
      return origBeacon(url, data);
    }};
  }}

  if (SHIELD_ACTIVE) {{
    var wrapTrackerConstructor = function (name) {{
      try {{
        var NativeCtor = window[name];
        if (typeof NativeCtor !== 'function') return;
        var Wrapped = function (url, protocols) {{
          if (isTracker(String(url || ''))) {{
            throw new Error('Blocked by Neel Shield');
          }}
          if (arguments.length > 1) return new NativeCtor(url, protocols);
          return new NativeCtor(url);
        }};
        Wrapped.prototype = NativeCtor.prototype;
        try {{ Object.setPrototypeOf(Wrapped, NativeCtor); }} catch (_e) {{}}
        window[name] = Wrapped;
      }} catch (_e) {{}}
    }};
    wrapTrackerConstructor('WebSocket');
    wrapTrackerConstructor('EventSource');
    wrapTrackerConstructor('Worker');
    wrapTrackerConstructor('SharedWorker');

    try {{
      if (window.Element && window.Element.prototype && typeof window.Element.prototype.setAttribute === 'function') {{
        var origSetAttribute = window.Element.prototype.setAttribute;
        window.Element.prototype.setAttribute = function (name, value) {{
          var lower = String(name || '').toLowerCase();
          if ((lower === 'src' || lower === 'href') && isTracker(String(value || ''))) return;
          return origSetAttribute.apply(this, arguments);
        }};
      }}
    }} catch (_e) {{}}
  }}

  var css = {cosmetic_css_json};
  if (css) {{
    var injectStyle = function () {{
      var target = document.head || document.documentElement;
      if (!target || document.getElementById('neel-cosmetic-style')) return;
      var style = document.createElement('style');
      style.id = 'neel-cosmetic-style';
      style.textContent = css;
      target.appendChild(style);
    }};
    if (document.head || document.documentElement) injectStyle();
    else document.addEventListener('DOMContentLoaded', injectStyle, {{ once: true }});
  }}

  // Lightweight MutationObserver for dynamic tracker nodes and newly attached media
  try {{
    var observer = new MutationObserver(function (mutations) {{
      for (var i = 0; i < mutations.length; i++) {{
        var mutation = mutations[i];
        var node = mutation.target;
        if (SHIELD_ACTIVE && mutation.type === 'attributes') {{
          var attr = String(mutation.attributeName || '').toLowerCase();
          if ((attr === 'src' || attr === 'href') && node.nodeType === 1) {{
            var current = node.getAttribute && node.getAttribute(attr);
            if (current && isTracker(current)) {{
              node.remove();
            }}
          }}
          continue;
        }}
        var added = mutation.addedNodes;
        for (var j = 0; j < added.length; j++) {{
          var addedNode = added[j];
          if (!addedNode || addedNode.nodeType !== 1) continue;
          var tag = addedNode.tagName;
          if (SHIELD_ACTIVE && (tag === 'SCRIPT' || tag === 'IFRAME' || tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SOURCE' || tag === 'TRACK' || tag === 'LINK' || tag === 'EMBED' || tag === 'OBJECT')) {{
            var src = addedNode.getAttribute && (addedNode.getAttribute('src') || addedNode.getAttribute('href') || addedNode.getAttribute('data'));
            if (src && isTracker(src)) {{
              addedNode.remove();
              continue;
            }}
          }}
          if (__neelMuted && (tag === 'AUDIO' || tag === 'VIDEO')) {{
            addedNode.muted = true;
          }}
        }}
      }}
    }});
    var observeOptions = {{ childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href'] }};
    if (document.documentElement) {{
      observer.observe(document.documentElement, observeOptions);
    }} else {{
      document.addEventListener('DOMContentLoaded', function () {{
        observer.observe(document.documentElement || document, observeOptions);
      }}, {{ once: true }});
    }}
  }} catch (_e) {{}}
}})();"#,
        muted_literal = muted_literal,
        domains_json = domains_json,
        cosmetic_css_json = cosmetic_css_json,
        tab_id_json = tab_id_json,
        restore_scroll_json = restore_scroll_json
    )
}

#[tauri::command]
async fn open_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
    rect: ViewportRect,
    private_mode: bool,
    muted: Option<bool>,
    generation: Option<u64>,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;
    let rect = validate_rect(&rect)?;
    let mut parsed = parse_web_url(&url)?;

    let (https_only, previous_generation) = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        (guard.privacy.https_only, guard.tab_generations.get(&tab_id).copied())
    };
    if https_only && parsed.scheme() == "http" {
        upgrade_to_https(&mut parsed)?;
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

    let (
        shield_active,
        cosmetic_blocking,
        low_bandwidth,
        strip_params,
        zoom_level,
        restore_scroll,
    ) = {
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
        let active = is_shield_active_for_host(&guard.privacy, &host);
        let zoom = *guard.tab_zooms.get(&tab_id).unwrap_or(&1.0);
        (
            active,
            guard.privacy.cosmetic_blocking,
            guard.privacy.low_bandwidth,
            guard.privacy.strip_tracking_params,
            zoom,
            guard.tab_scroll.get(&tab_id).copied(),
        )
    };

    if shield_active && strip_params {
        parsed = strip_tracking_params(parsed);
    }

    if let Some(existing) = app.get_webview(&label) {
        if !recreate_webview {
            let _ = existing.set_position(LogicalPosition::new(rect.x, rect.y));
            let _ = existing
                .set_size(LogicalSize::new(rect.width.max(120.0), rect.height.max(120.0)));
            let _ = existing.set_zoom(zoom_level);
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
    let state_for_dl = Arc::clone(&*state);
    let generation_for_load = requested_generation;
    let app_for_load = app.clone();
    let app_for_title = app.clone();
    let app_for_popup = app.clone();
    let app_for_dl = app.clone();
    let tab_id_for_load = tab_id.clone();
    let tab_id_for_title = tab_id.clone();
    let tab_id_for_popup = tab_id.clone();

    let init_script = build_child_init_script(
        shield_active,
        cosmetic_blocking,
        low_bandwidth,
        initial_muted,
        &tab_id,
        restore_scroll,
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
                if guard.privacy.https_only && scheme == "http" {
                    return false;
                }
                if let Some(nav_host) = nav_url.host_str() {
                    if is_shield_active_for_host(&guard.privacy, nav_host)
                        && host_matches_tracker(nav_host)
                    {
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
            let scheme = url.scheme();
            if scheme == "http" || scheme == "https" {
                let mut blocked = false;
                let mut popup_url = url.clone();
                if let Some(h) = url.host_str() {
                    if let Ok(guard) = state_for_popup.lock() {
                        if is_shield_active_for_host(&guard.privacy, h) && host_matches_tracker(h)
                        {
                            blocked = true;
                        }
                        if guard.privacy.https_only && popup_url.scheme() == "http" {
                            let _ = upgrade_to_https(&mut popup_url);
                        }
                    }
                }
                if !blocked {
                    let _ = app_for_popup.emit_to(
                        "main",
                        "neel:native-open-tab",
                        NativeOpenTabEvent {
                            url: popup_url.to_string(),
                            source_tab_id: tab_id_for_popup.clone(),
                            generation: generation_for_load,
                        },
                    );
                }
            }
            NewWindowResponse::Deny
        })
        .on_download(move |wv, event| {
            let is_private = {
                if let Ok(guard) = state_for_dl.lock() {
                    guard
                        .tab_labels
                        .iter()
                        .find(|(_, label)| label.as_str() == wv.label())
                        .map(|(tab_id, _)| guard.tab_private.contains(tab_id))
                        .unwrap_or(false)
                } else {
                    false
                }
            };
            match event {
                DownloadEvent::Requested { url, destination } => {
                    let scheme = url.scheme();
                    if scheme != "http" && scheme != "https" && scheme != "blob" && scheme != "data"
                    {
                        return false;
                    }
                    let suggested = destination
                        .file_name()
                        .and_then(|s| s.to_str())
                        .or_else(|| url.path_segments().and_then(|s| s.last()))
                        .unwrap_or("download");
                    let safe_name = sanitize_download_filename(suggested);
                    let dl_dir = match app_for_dl.path().download_dir() {
                        Ok(dir) => dir,
                        Err(_) => return false,
                    };
                    let target = {
                        let mut guard = match state_for_dl.lock() {
                            Ok(guard) => guard,
                            Err(_) => return false,
                        };
                        let target =
                            unique_download_path(&dl_dir, &safe_name, &guard.reserved_download_paths);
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
                    *destination = target;
                    let _ = app_for_dl.emit_to(
                        "main",
                        "neel:native-download",
                        NativeDownloadEvent {
                            file_name: safe_name,
                            status: "started".to_string(),
                            path: None,
                        },
                    );
                }
                DownloadEvent::Finished {
                    url,
                    path,
                    success,
                } => {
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
                    let _ = app_for_dl.emit_to(
                        "main",
                        "neel:native-download",
                        NativeDownloadEvent {
                            file_name: name,
                            status: if success {
                                "finished".to_string()
                            } else {
                                "failed".to_string()
                            },
                            path: path.map(|p| p.to_string_lossy().to_string()),
                        },
                    );
                }
                _ => {}
            }
            true
        })
        .on_page_load(move |_wv, payload| {
            if payload.url().as_str() == "about:blank" {
                return;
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
                    url: payload.url().to_string(),
                    phase: phase.to_string(),
                    generation: generation_for_load,
                },
            );
        });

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
async fn sync_native_viewport(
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
            guard.tab_rects.insert(pane.tab_id.clone(), pane.rect.clone());
        }
        guard
            .tab_labels
            .iter()
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    };

    let pane_map: HashMap<&str, &ViewportRect> = panes
        .iter()
        .map(|p| (p.tab_id.as_str(), &p.rect))
        .collect();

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
async fn set_tab_muted(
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

#[tauri::command]
async fn set_tab_zoom(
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
        wv.set_zoom(clamped)
            .map_err(|e| format!("Zoom update failed: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
fn get_window_maximized(app: AppHandle) -> Result<bool, String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .is_maximized()
        .map_err(|e| format!("Unable to read window state: {}", e))
}

#[tauri::command]
fn minimize_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .minimize()
        .map_err(|e| format!("Unable to minimize window: {}", e))
}

#[tauri::command]
fn toggle_maximize_window(app: AppHandle) -> Result<bool, String> {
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
fn close_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;
    window
        .close()
        .map_err(|e| format!("Unable to close window: {}", e))
}

#[tauri::command]
async fn get_tab_scroll(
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
async fn save_tab_scroll(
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
async fn reload_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    generation: Option<u64>,
) -> Result<(), String> {
    validate_tab_id(&tab_id)?;

    let (url, rect, private_mode, muted, next_generation) = {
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
        (
            url,
            rect,
            guard.tab_private.contains(&tab_id),
            guard.muted_tabs.contains(&tab_id),
            generation.unwrap_or_else(|| current_generation.saturating_add(1)),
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
        }
    }
    if let Some(wv) = app.get_webview(&label) {
        let _ = wv.close();
    }
    Ok(())
}

#[tauri::command]
async fn close_native_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
) -> Result<(), String> {
    close_native_tab_inner(app, state, tab_id, false).await
}

#[tauri::command]
async fn sleep_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
) -> Result<(), String> {
    close_native_tab_inner(app, state, tab_id, true).await
}

#[tauri::command]
async fn wake_tab(
    app: AppHandle,
    state: State<'_, SharedBrowserState>,
    tab_id: String,
    url: String,
    rect: ViewportRect,
    private_mode: bool,
    muted: Option<bool>,
    generation: Option<u64>,
) -> Result<(), String> {
    let next_generation = {
        let guard = state.lock().map_err(|_| "State lock failed".to_string())?;
        generation.unwrap_or_else(|| {
            guard
                .tab_generations
                .get(&tab_id)
                .copied()
                .unwrap_or(0)
                .saturating_add(1)
        })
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
    )
    .await
}

#[tauri::command]
async fn set_privacy_settings(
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

    let mut guard = state.lock().map_err(|_| "State lock failed".to_string())?;
    guard.privacy = PrivacySettings {
        shield_enabled: settings.shield_enabled,
        https_only: settings.https_only,
        cosmetic_blocking: settings.cosmetic_blocking,
        strip_tracking_params: settings.strip_tracking_params,
        low_bandwidth: settings.low_bandwidth,
        disabled_hosts: dedup.into_iter().collect(),
    };
    Ok(())
}

#[tauri::command]
async fn burn_session(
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
        guard.reserved_download_paths.clear();
        guard.privacy = PrivacySettings::default();
        let downloads = guard
            .private_downloads
            .drain()
            .map(PathBuf::from)
            .collect();
        (guard.tab_labels.drain().map(|(_, label)| label).collect(), downloads)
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
        Err(format!("Session burn completed with errors: {}", errors.join("; ")))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared_state: SharedBrowserState = Arc::new(Mutex::new(BrowserState::default()));

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(shared_state)
        .on_window_event(move |window, event| {
            if window.label() != "main" {
                return;
            }
            if matches!(event, WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }) {
                let _ = window.app_handle().emit_to("main", "neel:window-resized", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_native_tab,
            sync_native_viewport,
            set_tab_muted,
            set_tab_zoom,
            get_tab_scroll,
            save_tab_scroll,
            reload_native_tab,
            close_native_tab,
            sleep_tab,
            wake_tab,
            set_privacy_settings,
            burn_session,
            get_window_maximized,
            minimize_window,
            toggle_maximize_window,
            close_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running Neel Browser desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn reserves_download_paths() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("neel-dl-test-{}-{}", std::process::id(), unique));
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
    fn sanitizes_download_names() {
        assert_eq!(
            sanitize_download_filename("../../report.pdf"),
            "report.pdf"
        );
        assert_eq!(sanitize_download_filename("CON.txt"), "neel-CON.txt");
        assert_eq!(sanitize_download_filename("CON .txt"), "neel-CON .txt");
        assert_eq!(sanitize_download_filename("LPT9 .pdf"), "neel-LPT9 .pdf");
        assert_eq!(sanitize_download_filename("   "), "neel-download");
        assert_eq!(sanitize_download_filename(".."), "neel-download");
    }

    #[test]
    fn strips_tracking_parameters() {
        let parsed = parse_web_url("https://example.com/a?utm_source=news&id=7&fbclid=xyz").unwrap();
        let stripped = strip_tracking_params(parsed);
        assert_eq!(stripped.as_str(), "https://example.com/a?id=7");
    }
}
