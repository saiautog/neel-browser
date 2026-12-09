use serde::Deserialize;
use std::sync::OnceLock;
use url::Url;

use crate::state::PrivacySettings;
use crate::validation::normalize_host;

const SHARED_SHIELD_RULES_JSON: &str = include_str!("../../../shared/shield-rules.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTrackerGroup {
    domains: Vec<String>,
    #[serde(default)]
    domain_prefixes: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawShieldRulesFile {
    tracker_rules: Vec<RawTrackerGroup>,
    tracking_query_params: Vec<String>,
    cosmetic_ad_selectors: Vec<String>,
}

pub struct ShieldRules {
    pub tracker_domains: Vec<String>,
    pub tracker_prefixes: Vec<String>,
    pub tracking_query_params: Vec<String>,
    pub cosmetic_ad_selectors: Vec<String>,
}

static SHIELD_RULES: OnceLock<ShieldRules> = OnceLock::new();

pub fn shield_rules() -> &'static ShieldRules {
    SHIELD_RULES.get_or_init(|| {
        let parsed: RawShieldRulesFile = serde_json::from_str(SHARED_SHIELD_RULES_JSON)
            .expect("shared/shield-rules.json must be valid JSON");
        let mut tracker_domains = Vec::new();
        let mut tracker_prefixes = Vec::new();
        for group in parsed.tracker_rules {
            for d in group.domains {
                tracker_domains.push(d.to_ascii_lowercase());
            }
            for p in group.domain_prefixes {
                tracker_prefixes.push(p.to_ascii_lowercase());
            }
        }
        let tracking_query_params = parsed
            .tracking_query_params
            .into_iter()
            .map(|p| p.to_ascii_lowercase())
            .collect();
        ShieldRules {
            tracker_domains,
            tracker_prefixes,
            tracking_query_params,
            cosmetic_ad_selectors: parsed.cosmetic_ad_selectors,
        }
    })
}

pub fn host_matches_tracker(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    let rules = shield_rules();
    if rules
        .tracker_domains
        .iter()
        .any(|domain| lower == *domain || lower.ends_with(&format!(".{}", domain)))
    {
        return true;
    }
    rules
        .tracker_prefixes
        .iter()
        .any(|prefix| lower.starts_with(prefix) || lower.contains(&format!(".{}", prefix)))
}

pub fn is_shield_active_for_host(privacy: &PrivacySettings, host: &str) -> bool {
    if !privacy.shield_enabled {
        return false;
    }
    let stripped = normalize_host(host);
    !privacy
        .disabled_hosts
        .iter()
        .any(|h| normalize_host(h) == stripped)
}

pub fn strip_tracking_params(mut parsed: Url) -> Url {
    let params = &shield_rules().tracking_query_params;
    let pairs: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(k, _)| {
            let lower = k.to_ascii_lowercase();
            !lower.starts_with("utm_") && !params.iter().any(|p| p == &lower)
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

pub fn build_privacy_update_script(privacy: &PrivacySettings) -> String {
    let privacy_json = serde_json::to_string(privacy).unwrap_or_else(|_| "{}".to_string());
    format!(
        "if (typeof window.__neelUpdatePrivacy === 'function') window.__neelUpdatePrivacy({});",
        privacy_json
    )
}

pub fn build_child_init_script(
    privacy: &PrivacySettings,
    initial_muted: bool,
    tab_id: &str,
    restore_scroll: Option<(f64, f64)>,
    intercept_downloads: bool,
) -> String {
    let rules = shield_rules();
    let domains_json =
        serde_json::to_string(&rules.tracker_domains).unwrap_or_else(|_| "[]".to_string());
    let prefixes_json =
        serde_json::to_string(&rules.tracker_prefixes).unwrap_or_else(|_| "[]".to_string());

    let cosmetic_css = format!(
        "{} {{ display: none !important; visibility: hidden !important; height: 0 !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }}",
        rules.cosmetic_ad_selectors.join(", ")
    );
    let cosmetic_css_json =
        serde_json::to_string(&cosmetic_css).unwrap_or_else(|_| "\"\"".to_string());
    let low_bandwidth_css_json = serde_json::to_string(
        "img, picture, video, audio, source, canvas, svg, iframe { display: none !important; }",
    )
    .unwrap_or_else(|_| "\"\"".to_string());

    // Fingerprint protection: real patches driven by the privacy toggles.
    // Changes apply on the next page load (the patches are per document).
    let fingerprint_protection = r#"
  (function () {
    var p = __neelPrivacy || {};
    try {
      if (p.blockCanvasFingerprint && window.HTMLCanvasElement && !window.__neelCanvasPatched) {
        window.__neelCanvasPatched = true;
        var seed = Math.floor(Math.random() * 1000) + 1;
        var farb = function (data) {
          for (var i = 0; i < data.length; i += 4) {
            data[i] = (data[i] + seed) & 255;
            data[i + 1] = (data[i + 1] + seed * 2) & 255;
            data[i + 2] = (data[i + 2] + seed * 3) & 255;
          }
        };
        var origURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function () {
          try {
            var ctx = this.getContext('2d');
            if (ctx) {
              var img = ctx.getImageData(0, 0, this.width, this.height);
              farb(img.data);
              ctx.putImageData(img, 0, 0);
            }
          } catch (_e) {}
          return origURL.apply(this, arguments);
        };
        if (window.CanvasRenderingContext2D) {
          var origGID = CanvasRenderingContext2D.prototype.getImageData;
          CanvasRenderingContext2D.prototype.getImageData = function () {
            var img = origGID.apply(this, arguments);
            try { farb(img.data); } catch (_e) {}
            return img;
          };
        }
      }
      if (p.blockAudioFingerprint && window.AnalyserNode && !window.__neelAudioPatched) {
        window.__neelAudioPatched = true;
        var origFloat = AnalyserNode.prototype.getFloatFrequencyData;
        AnalyserNode.prototype.getFloatFrequencyData = function (arr) {
          origFloat.apply(this, arguments);
          try { for (var i = 0; i < arr.length; i += 100) arr[i] += (Math.random() - 0.5) * 1e-6; } catch (_e) {}
        };
        var origByte = AnalyserNode.prototype.getByteFrequencyData;
        AnalyserNode.prototype.getByteFrequencyData = function (arr) {
          origByte.apply(this, arguments);
          try { for (var i = 0; i < arr.length; i += 100) arr[i] = (arr[i] + ((Math.random() * 3) | 0)) & 255; } catch (_e) {}
        };
      }
      if (p.blockWebrtcLocalIp && window.RTCPeerConnection && !window.__neelRtcPatched) {
        window.__neelRtcPatched = true;
        var origRTC = window.RTCPeerConnection;
        var privateIp = /(^|[\s(])(?:10\.\d{1,3}(?:\.\d{1,3}){2}|127\.\d{1,3}(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4})([\s)]|$)/gi;
        var scrub = function (text) {
          return typeof text === 'string' ? text.replace(privateIp, '$1 0.0.0.0 $2') : text;
        };
        var WrappedRTC = function (config) {
          var pc = new origRTC(config);
          try {
            var origAdd = pc.addEventListener;
            pc.addEventListener = function (type, listener, opts) {
              if (type === 'icecandidate' && typeof listener === 'function') {
                var wrapped = function (e) {
                  try {
                    if (e.candidate && e.candidate.candidate) {
                      Object.defineProperty(e.candidate, 'candidate', {
                        value: scrub(e.candidate.candidate),
                        configurable: true,
                      });
                    }
                  } catch (_e) {}
                  return listener.call(this, e);
                };
                return origAdd.call(this, type, wrapped, opts);
              }
              return origAdd.apply(this, arguments);
            };
          } catch (_e) {}
          return pc;
        };
        WrappedRTC.prototype = origRTC.prototype;
        window.RTCPeerConnection = WrappedRTC;
      }
    } catch (_e) {}
  })();
"#;

    let privacy_json = serde_json::to_string(privacy).unwrap_or_else(|_| "{}".to_string());
    let muted_literal = if initial_muted { "true" } else { "false" };
    let tab_id_json = serde_json::to_string(tab_id).unwrap_or_else(|_| "\"\"".to_string());
    let restore_scroll_json =
        serde_json::to_string(&restore_scroll).unwrap_or_else(|_| "null".to_string());

    // Non-Windows engines (WKWebView, WebKitGTK) do not emit native download
    // events, so intercept anchor downloads in-page and route them through the
    // `queue_download` command, which streams the file to disk on all platforms.
    let download_interceptor = if intercept_downloads {
        r#"
  try {
    var __neelInvoke = (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) || (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
    if (__neelInvoke && window.HTMLAnchorElement) {
      var __neelQueueDownload = function (url, name) {
        try { __neelInvoke('queue_download', { tabId: __neelTabId, url: String(url), fileName: name || null }); } catch (_e) {}
      };
      var __neelOrigAnchorClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        try {
          var href = this.getAttribute('href') || this.href || '';
          if (this.hasAttribute('download') && /^https?:/i.test(href)) {
            __neelQueueDownload(href, this.getAttribute('download') || null);
            return;
          }
        } catch (_e) {}
        return __neelOrigAnchorClick.apply(this, arguments);
      };
    }
  } catch (_e) {}
"#
        .to_string()
    } else {
        String::new()
    };

    // Capture-phase click handler (fires for real user clicks, unlike the
    // prototype override above which only catches programmatic .click() calls).
    // Routes `target=_blank` / modified clicks to a new native tab and anchor
    // `download` clicks through the `queue_download` command so downloads work
    // deterministically on every engine (WebView2, WKWebView, WebKitGTK).
    let link_interceptor = r#"
  try {
    var __neelLinkInvoke = (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) || (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
    if (__neelLinkInvoke && document && document.addEventListener) {
      document.addEventListener('click', function (e) {
        try {
          var node = e.target;
          var a = node && node.closest ? node.closest('a[href]') : null;
          if (!a) return;
          var href = a.getAttribute('href') || a.href || '';
          if (!/^https?:/i.test(href)) return;
          if (a.hasAttribute('download')) {
            e.preventDefault();
            e.stopPropagation();
            __neelLinkInvoke('queue_download', { tabId: __neelTabId, url: href, fileName: a.getAttribute('download') || null });
            return;
          }
          var tgt = (a.getAttribute('target') || '').toLowerCase();
          var wantsNew = tgt === '_blank' || tgt === '_new' || tgt === '_popup' || e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1;
          if (wantsNew) {
            e.preventDefault();
            e.stopPropagation();
            __neelLinkInvoke('open_child_tab', { tabId: __neelTabId, url: href });
            return;
          }
        } catch (_e) {}
      }, true);
    }
  } catch (_e) {}
"#
        .to_string();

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

  // 2. Dynamic Host-Aware Native Neel Shield
  var TRACKERS = {domains_json};
  var TRACKER_PREFIXES = {prefixes_json};
  var COSMETIC_CSS = {cosmetic_css_json};
  var LOW_BANDWIDTH_CSS = {low_bandwidth_css_json};
  var __neelPrivacy = {privacy_json};
  {fingerprint_protection}

  function normalizeHost(host) {{
    var h = String(host || '').trim().toLowerCase();
    return h.indexOf('www.') === 0 ? h.slice(4) : h;
  }}

  function isShieldActiveForCurrentPage() {{
    if (!__neelPrivacy || !__neelPrivacy.shieldEnabled) return false;
    var currentHost = '';
    try {{
      currentHost = normalizeHost(window.location.hostname);
    }} catch (_e) {{}}
    if (!currentHost) return true;
    var disabled = Array.isArray(__neelPrivacy.disabledHosts) ? __neelPrivacy.disabledHosts : [];
    for (var i = 0; i < disabled.length; i++) {{
      if (normalizeHost(disabled[i]) === currentHost) return false;
    }}
    return true;
  }}

  function syncInjectedStyle(id, enabled, cssText) {{
    try {{
      var existing = document.getElementById(id);
      if (!enabled || !cssText) {{
        if (existing) existing.remove();
        return;
      }}
      if (existing) return;
      var target = document.head || document.documentElement;
      if (!target) return;
      var style = document.createElement('style');
      style.id = id;
      style.textContent = cssText;
      target.appendChild(style);
    }} catch (_e) {{}}
  }}

  function applyNeelStyles() {{
    var shieldOn = isShieldActiveForCurrentPage();
    syncInjectedStyle(
      'neel-cosmetic-style',
      shieldOn && Boolean(__neelPrivacy && __neelPrivacy.cosmeticBlocking),
      COSMETIC_CSS
    );
    syncInjectedStyle(
      'neel-low-bandwidth-style',
      Boolean(__neelPrivacy && __neelPrivacy.lowBandwidth),
      LOW_BANDWIDTH_CSS
    );
  }}

  window.__neelUpdatePrivacy = function (nextPrivacy) {{
    if (nextPrivacy && typeof nextPrivacy === 'object') {{
      __neelPrivacy = nextPrivacy;
      applyNeelStyles();
    }}
  }};

  function isTracker(raw) {{
    if (!isShieldActiveForCurrentPage() || !raw || typeof raw !== 'string') return false;
    try {{
      var u = new URL(raw, window.location.href);
      var h = u.hostname.toLowerCase();
      for (var i = 0; i < TRACKERS.length; i++) {{
        var d = TRACKERS[i];
        if (h === d || h.endsWith('.' + d)) return true;
      }}
      for (var j = 0; j < TRACKER_PREFIXES.length; j++) {{
        var p = TRACKER_PREFIXES[j];
        if (h.indexOf(p) === 0 || h.indexOf('.' + p) !== -1) return true;
      }}
      if (u.pathname.indexOf('/pagead/') !== -1 || u.pathname.indexOf('/aclk') === 0) return true;
    }} catch (_e) {{}}
    return false;
  }}

  if (typeof window.fetch === 'function') {{
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {{
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (isTracker(url)) {{
        return Promise.resolve(new Response('', {{ status: 204, statusText: 'Blocked by Neel Shield' }}));
      }}
      return origFetch(input, init);
    }};
  }}

  if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {{
    var origOpen = window.XMLHttpRequest.prototype.open;
    var origSend = window.XMLHttpRequest.prototype.send;
    window.XMLHttpRequest.prototype.open = function (_method, url) {{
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

  if (navigator && typeof navigator.sendBeacon === 'function') {{
    var origBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {{
      if (isTracker(String(url || ''))) return true;
      return origBeacon(url, data);
    }};
  }}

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

  if (document.head || document.documentElement) applyNeelStyles();
  else document.addEventListener('DOMContentLoaded', applyNeelStyles, {{ once: true }});

  try {{
    var observer = new MutationObserver(function (mutations) {{
      var shieldOn = isShieldActiveForCurrentPage();
      for (var i = 0; i < mutations.length; i++) {{
        var mutation = mutations[i];
        var node = mutation.target;
        if (shieldOn && mutation.type === 'attributes') {{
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
          if (shieldOn && (tag === 'SCRIPT' || tag === 'IFRAME' || tag === 'IMG' || tag === 'VIDEO' || tag === 'AUDIO' || tag === 'SOURCE' || tag === 'TRACK' || tag === 'LINK' || tag === 'EMBED' || tag === 'OBJECT')) {{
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
  {link_interceptor}
  {download_interceptor}
}})();"#,
        muted_literal = muted_literal,
        domains_json = domains_json,
        prefixes_json = prefixes_json,
        cosmetic_css_json = cosmetic_css_json,
        low_bandwidth_css_json = low_bandwidth_css_json,
        privacy_json = privacy_json,
        fingerprint_protection = fingerprint_protection,
        tab_id_json = tab_id_json,
        restore_scroll_json = restore_scroll_json,
        link_interceptor = link_interceptor,
        download_interceptor = download_interceptor
    )
}
