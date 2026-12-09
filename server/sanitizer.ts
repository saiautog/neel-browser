import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { SUPPORTED_IMAGE_MIMES } from './config.ts';
import { normalizeMimeType } from './network.ts';
import {
  escapeHtmlText,
  extractReaderArticle,
  isSafeImageSrc,
  type ReaderBlock,
  resolveSrcsetAttr,
  safeResolveUrl,
  sanitizeCssUrls,
} from './reader.ts';
import {
  COSMETIC_AD_SELECTORS,
  matchTrackerHost,
  type StrippedParamEntry,
  stripTrackingQueryParams,
  type TrackerCategory,
} from './shield.ts';

function buildBridgeScript(
  nonce: string,
  token: string,
  baseHref: string,
  privacy: { blockCanvas: boolean; blockAudio: boolean; blockWebRtc: boolean; gpc: boolean },
): string {
  return `<script nonce="${nonce}">
(function () {
  var TOKEN = ${JSON.stringify(token)};
  var BASE = ${JSON.stringify(baseHref)};
  var PRIVACY = ${JSON.stringify(privacy)};

  function postNav(url, newTab) {
    if (!url || !/^https?:\\/\\//i.test(url)) return;
    window.parent.postMessage({
      type: 'neel:navigate',
      token: TOKEN,
      url: url,
      newTab: Boolean(newTab)
    }, '*');
  }

  function postDownload(url, fileName) {
    if (!url || !/^https?:\\/\\//i.test(url)) return;
    window.parent.postMessage({
      type: 'neel:download',
      token: TOKEN,
      url: url,
      fileName: fileName || ''
    }, '*');
  }

  function postFindStats(count, active) {
    window.parent.postMessage({
      type: 'neel:find-stats',
      token: TOKEN,
      count: count,
      active: active,
    }, '*');
  }

  function fileNameFromUrl(url) {
    try {
      var path = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
      return decodeURIComponent(path);
    } catch (_err) {
      return '';
    }
  }

  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el.tagName !== 'A') {
      el = el.parentElement;
    }
    if (!el) return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#') return;
    if (!/^https?:\\/\\//i.test(href)) return;
    var looksLikeDownload = /\\.(zip|rar|7z|tar|gz|tgz|bz2|xz|pdf|docx?|xlsx?|pptx?|csv|txt|exe|msi|dmg|pkg|deb|rpm|apk|ipa|iso|mp3|m4a|wav|flac|mp4|mkv|mov|avi|webm)(?:[?#]|$)/i;
    if (el.hasAttribute('download') || looksLikeDownload.test(href)) {
      e.preventDefault();
      postDownload(href, el.getAttribute('download') || fileNameFromUrl(href));
      return;
    }
    e.preventDefault();
    postNav(href, e.metaKey || e.ctrlKey || e.shiftKey);
  }, true);

  var isMuted = false;

  function applyMuteState() {
    try {
      var media = document.querySelectorAll('audio, video');
      for (var i = 0; i < media.length; i++) {
        media[i].muted = isMuted;
      }
    } catch (_err) {
      // Ignore media access errors
    }
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.token !== TOKEN) return;
    if (data.type === 'neel:set-mute') {
      isMuted = Boolean(data.muted);
      applyMuteState();
    } else if (data.type === 'neel:find') {
      handleFind(String(data.query || ''), String(data.direction || 'set'));
    } else if (data.type === 'neel:scroll-to-text') {
      handleScrollToText(String(data.text || ''));
    } else if (data.type === 'neel:picture-in-picture') {
      handlePictureInPicture();
    }
  });

  function handlePictureInPicture() {
    try {
      var video = document.querySelector('video');
      if (!video) return;
      if (video.requestPictureInPicture) {
        if (document.pictureInPictureElement === video) {
          video.exitPictureInPicture();
        } else {
          video.requestPictureInPicture();
        }
      }
    } catch (_err) {
      // Ignore PiP errors
    }
  }

  function handleScrollToText(text) {
    if (!text) return;
    try {
      var found = window.find(text);
      if (found) {
        var sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          var range = sel.getRangeAt(0);
          range.startContainer?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
        }
      }
    } catch (_err) {
      // Ignore
    }
  }

  // Capture text selection on contextmenu for "search selection" feature.
  document.addEventListener(
    'contextmenu',
    function (e) {
      try {
        var sel = window.getSelection();
        var text = sel ? sel.toString().trim() : '';
        if (text) {
          var rect = sel.rangeCount > 0 ? sel.getRangeAt(0).getBoundingClientRect() : null;
          window.parent.postMessage(
            {
              type: 'neel:selection',
              token: TOKEN,
              text: text,
              x: rect ? rect.left : e.clientX,
              y: rect ? rect.top : e.clientY,
            },
            '*',
          );
        }
      } catch (_err) {
        // Ignore
      }
    },
    true,
  );

  // --- Privacy hardening ---
  // Canvas farbling: add imperceptible noise to every canvas read so the
  // fingerprint is unstable while the image still looks right.
  if (PRIVACY.blockCanvas) {
    try {
      var __neelSeed = Math.floor(Math.random() * 1e9) + 1;
      var __neelRand = function () {
        __neelSeed = (__neelSeed * 48271) % 2147483647;
        return __neelSeed / 2147483647 - 0.5;
      };
      var __neelNoise = function (data) {
        for (var i = 0; i < data.length; i += 4) {
          data[i] = Math.max(0, Math.min(255, data[i] + Math.round(__neelRand() * 2)));
          data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + Math.round(__neelRand() * 2)));
          data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + Math.round(__neelRand() * 2)));
        }
      };
      var __neelFarb = function (canvas) {
        try {
          var ctx = canvas.getContext('2d');
          if (!ctx || canvas.width === 0 || canvas.height === 0) return;
          var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          __neelNoise(img.data);
          ctx.putImageData(img, 0, 0);
        } catch (_err) {}
      };
      var __neelToDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function () {
        __neelFarb(this);
        return __neelToDataURL.apply(this, arguments);
      };
      var __neelToBlob = HTMLCanvasElement.prototype.toBlob;
      if (__neelToBlob) {
        HTMLCanvasElement.prototype.toBlob = function () {
          __neelFarb(this);
          return __neelToBlob.apply(this, arguments);
        };
      }
      var __neelGetImageData = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function () {
        var img = __neelGetImageData.apply(this, arguments);
        __neelNoise(img.data);
        return img;
      };
    } catch (_err) {
      // Ignore
    }
  }

  // Audio fingerprint noise: perturb the analyser readbacks fingerprinters use.
  if (PRIVACY.blockAudio) {
    try {
      if (typeof AnalyserNode !== 'undefined') {
        var __neelAudioNoise = function (arr) {
          if (!arr || !arr.length) return arr;
          var n = Math.min(arr.length, 64);
          for (var i = 0; i < n; i++) arr[i] += (Math.random() - 0.5) * 1e-4;
          return arr;
        };
        var __neelFloatFreq = AnalyserNode.prototype.getFloatFrequencyData;
        AnalyserNode.prototype.getFloatFrequencyData = function (arr) {
          __neelFloatFreq.call(this, arr);
          return __neelAudioNoise(arr);
        };
        var __neelByteFreq = AnalyserNode.prototype.getByteFrequencyData;
        AnalyserNode.prototype.getByteFrequencyData = function (arr) {
          __neelByteFreq.call(this, arr);
          return __neelAudioNoise(arr);
        };
      }
    } catch (_err) {
      // Ignore
    }
  }

  // WebRTC local IP leak protection: scrub addresses out of ICE candidates.
  if (PRIVACY.blockWebRtc) {
    try {
      if (typeof RTCPeerConnection !== 'undefined') {
        var __neelScrub = function (candidate) {
          if (!candidate || !candidate.candidate) return candidate;
          try {
            var text = String(candidate.candidate)
              .replace(/(\\d{1,3}\\.){3}\\d{1,3}/g, '0.0.0.0')
              .replace(/\\b[0-9a-f]{1,4}(:[0-9a-f]{1,4}){3,7}\\b/gi, '::');
            return new RTCIceCandidate({
              candidate: text,
              sdpMid: candidate.sdpMid,
              sdpMLineIndex: candidate.sdpMLineIndex,
              usernameFragment: candidate.usernameFragment,
            });
          } catch (_err) {
            return candidate;
          }
        };
        var __neelAddListener = RTCPeerConnection.prototype.addEventListener;
        RTCPeerConnection.prototype.addEventListener = function (type, listener, opts) {
          if (type === 'icecandidate' && typeof listener === 'function') {
            var wrapped = function (event) {
              try {
                Object.defineProperty(event, 'candidate', {
                  value: __neelScrub(event.candidate),
                  configurable: true,
                });
              } catch (_err) {}
              return listener.call(this, event);
            };
            return __neelAddListener.call(this, type, wrapped, opts);
          }
          return __neelAddListener.apply(this, arguments);
        };
      }
    } catch (_err) {
      // Ignore
    }
  }

  // GPC header - mark all fetch requests
  var originalFetch = window.fetch;
  window.fetch = function (input, init) {
    var headers = new Headers(init && init.headers);
    headers.set('Sec-GPC', '1');
    var newInit = init ? { ...init, headers: headers } : { headers: headers };
    return originalFetch(input, newInit);
  };

  // Set default referrer policy
  if (!document.referrerPolicy) {
    try {
      document.referrerPolicy = 'strict-origin-when-cross-origin';
    } catch (_err) {
      // Ignore
    }
  }

  function handleFind(query, direction) {
    var state = window.__neelFind || { marks: [], active: -1 };
    state.marks.forEach(function (m) {
      try {
        if (m.parentNode) {
          m.parentNode.replaceChild(document.createTextNode(m.text), m);
        }
      } catch (_err) {
        // Ignore
      }
    });
    state.marks = [];

    if (!query) {
      window.__neelFind = state;
      postFindStats(0, 0);
      return;
    }

    var term = query.toLowerCase();
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      try {
        if (
          node.parentElement &&
          /^(script|style|iframe)$/i.test(node.parentElement.tagName)
        ) {
          continue;
        }
      } catch (_err) {
        // Ignore
      }
      var lv = node.nodeValue.toLowerCase();
      var i = 0;
      while ((i = lv.indexOf(term, i)) >= 0) {
        nodes.push({ node: node, idx: i });
        i += term.length;
      }
    }

    if (nodes.length === 0) {
      window.__neelFind = state;
      postFindStats(0, 0);
      return;
    }

    var active = state.active;
    if (direction === 'set') {
      active = 0;
    } else if (direction === 'next') {
      active = (active + 1) % nodes.length;
    } else {
      active = (active - 1 + nodes.length) % nodes.length;
    }

    var marks = [];
    var frag = document.createDocumentFragment();
    nodes.forEach(function (m, i) {
      var text = m.node.nodeValue;
      var before = text.slice(0, m.idx);
      var word = text.slice(m.idx, m.idx + term.length);
      var after = text.slice(m.idx + term.length);
      var mark = document.createElement('mark');
      mark.className = 'neel-find-mark';
      mark.style.background = i === active ? '#f59e0b' : '#fde68a';
      mark.style.padding = '0 1px';
      mark.textContent = word;
      var parent = m.node.parentNode;
      if (before) frag.appendChild(document.createTextNode(before));
      frag.appendChild(mark);
      if (after) frag.appendChild(document.createTextNode(after));
      parent.replaceChild(frag, m.node);
      marks.push({ node: mark, text: word });
    });

    var activeMark = marks[active];
    try {
      activeMark.scrollIntoView({ block: 'center', inline: 'nearest' });
    } catch (_err) {
      // Ignore scroll errors
    }

    window.__neelFind = { marks: marks, active: active };
    postFindStats(nodes.length, active < nodes.length ? active + 1 : 0);
  }

  document.addEventListener('play', function (e) {
    if (!isMuted) return;
    var target = e.target;
    if (target && (target.tagName === 'AUDIO' || target.tagName === 'VIDEO')) {
      target.muted = true;
    }
  }, true);

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    e.preventDefault();
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    var action = form.getAttribute('data-neel-action') || form.getAttribute('action') || BASE;
    try {
      var target = new URL(action, BASE);
      var fd = new FormData(form);
      fd.forEach(function (val, key) {
        if (typeof val === 'string') {
          target.searchParams.set(key, val);
        }
      });
      postNav(target.toString(), false);
    } catch (_err) {
      // Ignore malformed form actions
    }
  }, true);
})();
</script>`;
}

function buildNonHtmlDocument(
  mime: string,
  rawHtml: string,
  rawBuffer: Buffer | undefined,
  baseUrl: URL,
): string | null {
  if (SUPPORTED_IMAGE_MIMES.has(mime) && rawBuffer) {
    const safeMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
    const dataUri = `data:${safeMime};base64,${rawBuffer.toString('base64')}`;
    const filename = baseUrl.pathname.split('/').filter(Boolean).pop() || baseUrl.hostname;
    return `<!doctype html><html><head><title>${escapeHtmlText(filename)}</title><style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;box-sizing:border-box}img{max-width:100%;max-height:85vh;object-fit:contain;border-radius:6px;background:repeating-conic-gradient(#1e293b 0% 25%,#0f172a 0% 50%) 50%/16px 16px}.meta{margin-top:12px;font-size:12px;color:#94a3b8}</style></head><body><img src="${dataUri}" alt="${escapeHtmlText(filename)}" /><div class="meta">${escapeHtmlText(filename)} · ${escapeHtmlText(safeMime)} · ${(rawBuffer.byteLength / 1024).toFixed(1)} KB</div></body></html>`;
  }

  if (mime === 'application/json' || mime.endsWith('+json')) {
    let formatted = rawHtml;
    try {
      formatted = JSON.stringify(JSON.parse(rawHtml), null, 2);
    } catch {
      // Keep raw text if invalid JSON
    }
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)} — JSON</title><style>body{margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(formatted)}</pre></body></html>`;
  }

  if (
    mime === 'application/rss+xml' ||
    mime === 'application/atom+xml' ||
    mime === 'application/xml' ||
    mime === 'text/xml' ||
    mime.endsWith('+xml')
  ) {
    const $xml = cheerio.load(rawHtml, { xmlMode: true });
    const feedItems = $xml('item, entry');
    if (feedItems.length > 0) {
      const feedTitle =
        $xml('channel > title, feed > title').first().text().trim() || baseUrl.hostname;
      const listHtml: string[] = [];
      feedItems.slice(0, 60).each((_, item) => {
        const $item = $xml(item);
        const title = $item.find('title').first().text().trim() || 'Untitled entry';
        const link =
          $item.find('link').first().attr('href') || $item.find('link').first().text().trim() || '';
        const resolved = safeResolveUrl(link, baseUrl);
        const summary = $item
          .find('description, summary')
          .first()
          .text()
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 260);
        const pubDate = $item.find('pubDate, updated, published').first().text().trim();
        listHtml.push(
          `<article style="padding:14px 0;border-bottom:1px solid #e2e8f0"><h2 style="margin:0 0 4px;font-size:16px">${
            resolved
              ? `<a href="${escapeHtmlText(resolved)}" style="color:#1d4ed8;text-decoration:none">${escapeHtmlText(title)}</a>`
              : escapeHtmlText(title)
          }</h2>${pubDate ? `<div style="font-size:12px;color:#64748b;margin-bottom:6px">${escapeHtmlText(pubDate)}</div>` : ''}${
            summary
              ? `<p style="margin:0;font-size:14px;color:#334155">${escapeHtmlText(summary)}</p>`
              : ''
          }</article>`,
        );
      });
      return `<!doctype html><html><head><title>${escapeHtmlText(feedTitle)}</title><style>body{max-width:780px;margin:0 auto;padding:28px 24px 64px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#fff}h1{font-size:22px;margin:0 0 16px;padding-bottom:12px;border-bottom:2px solid #e2e8f0}</style></head><body><h1>${escapeHtmlText(feedTitle)}</h1>${listHtml.join('')}</body></html>`;
    }
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)} — XML</title><style>body{margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(rawHtml)}</pre></body></html>`;
  }

  if (
    mime === 'text/plain' ||
    mime === 'text/css' ||
    mime === 'text/csv' ||
    mime === 'text/markdown'
  ) {
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)}</title><style>body{margin:0;padding:24px;background:#ffffff;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.6}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(rawHtml)}</pre></body></html>`;
  }

  return null;
}

function stripCommentNodes($: cheerio.CheerioAPI) {
  $('*')
    .contents()
    .each((_, node) => {
      if (node.type === 'comment') {
        $(node).remove();
      }
    });
  $.root()
    .contents()
    .each((_, node) => {
      if (node.type === 'comment') {
        $(node).remove();
      }
    });
}

export function sanitizeAndInspectHtml(options: {
  rawHtml: string;
  rawBuffer?: Buffer;
  finalUrl: string;
  contentType: string;
  rawBytes: number;
  strippedCookieHeaders: number;
  durationMs: number;
  initialStrippedParams: StrippedParamEntry[];
  shieldEnabled: boolean;
  cosmeticBlocking: boolean;
  stripTrackingParams: boolean;
  lowBandwidth: boolean;
  blockCanvasFingerprint?: boolean;
  blockAudioFingerprint?: boolean;
  blockWebRTCLocalIP?: boolean;
  upgradedFromHttp: boolean;
}) {
  const baseUrl = new URL(options.finalUrl);
  let lowBandwidthSavedBytes = 0;
  const blockedItems: {
    id: string;
    host: string;
    target: string;
    category: TrackerCategory;
    reason: string;
    estimatedBytes: number;
  }[] = [];
  const strippedParams = [...options.initialStrippedParams];
  let counter = 0;

  const addBlocked = (
    host: string,
    target: string,
    category: TrackerCategory,
    reason: string,
    estimatedBytes: number,
  ) => {
    counter += 1;
    blockedItems.push({
      id: `blk-${counter}`,
      host,
      target: target.length > 96 ? `${target.slice(0, 96)}...` : target,
      category,
      reason,
      estimatedBytes,
    });
  };

  const mime = normalizeMimeType(options.contentType);
  const nonHtmlDoc = buildNonHtmlDocument(mime, options.rawHtml, options.rawBuffer, baseUrl);
  const htmlSource = nonHtmlDoc ?? options.rawHtml;

  const $ = cheerio.load(htmlSource);

  stripCommentNodes($);

  $('noscript').each((_, el) => {
    const $el = $(el);
    const inHead = $el.parents('head').length > 0;
    if (inHead) {
      $el.remove();
      return;
    }
    const rawInner = $el.html() || '';
    if (!rawInner.trim()) {
      $el.remove();
      return;
    }
    $el.replaceWith(rawInner);
  });

  $('template').remove();
  stripCommentNodes($);

  const pageTitle =
    $('title').first().text().replace(/\s+/g, ' ').trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    baseUrl.hostname;

  const readerArticle = nonHtmlDoc
    ? {
        title: pageTitle,
        siteName: baseUrl.hostname.replace(/^www\./, ''),
        wordCount: 0,
        readingTimeMinutes: 1,
        isReadable: false,
        blocks: [] as ReaderBlock[],
      }
    : extractReaderArticle($, baseUrl, pageTitle);

  $('script').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('src');
    const inlineText = $el.html() || '';

    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      let host = baseUrl.hostname;
      try {
        if (resolved) host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
      const matched = matchTrackerHost(host, resolved || src);
      if (matched && options.shieldEnabled) {
        addBlocked(host, resolved || src, matched.category, matched.reason, matched.estimatedBytes);
      } else if (
        options.shieldEnabled &&
        host !== baseUrl.hostname &&
        !host.endsWith(`.${baseUrl.hostname}`)
      ) {
        addBlocked(
          host,
          resolved || src,
          'Third-Party Scripts',
          'Third-party script neutralized in web preview sandbox',
          28000,
        );
      }
    } else if (inlineText.trim().length > 0 && options.shieldEnabled) {
      const hasTrackerSignature =
        /(gtag\(|ga\(|fbq\(|_paq|mixpanel|amplitude|hotjar|clarity\(|dataLayer|adsbygoogle|doubleclick)/i.test(
          inlineText,
        );
      if (hasTrackerSignature) {
        addBlocked(
          baseUrl.hostname,
          'Inline analytics / ad initializer',
          'Analytics',
          'Inline tracking bootstrap removed',
          Math.max(Buffer.byteLength(inlineText, 'utf8'), 4096),
        );
      }
    }
    $el.remove();
  });

  $('iframe, object, embed, applet, base').each((_, el) => {
    const $el = $(el);
    const tag = el.tagName?.toLowerCase();
    const src = $el.attr('src') || $el.attr('data') || '';
    if (tag === 'iframe' && src && options.shieldEnabled) {
      const resolved = safeResolveUrl(src, baseUrl);
      let host = baseUrl.hostname;
      try {
        if (resolved) host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
      const matched = matchTrackerHost(host, resolved || src);
      if (matched) {
        addBlocked(host, resolved || src, matched.category, matched.reason, matched.estimatedBytes);
      }
    }
    $el.remove();
  });

  // The injected CSP always sets media-src 'none', so media elements can never
  // load in web mode. Remove them (and count them as blocked) instead of
  // leaving CSP violation errors in the console.
  $('video, audio, source, track').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('src') || $el.attr('data') || '';
    if (src && options.shieldEnabled) {
      const resolved = safeResolveUrl(src, baseUrl);
      let host = baseUrl.hostname;
      try {
        if (resolved) host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
      addBlocked(host, resolved || src, 'Media', 'Media element blocked (media-src none)', 12000);
    }
    $el.remove();
  });

  $('meta[http-equiv]').each((_, el) => {
    const httpEquiv = ($(el).attr('http-equiv') || '').toLowerCase();
    if (httpEquiv === 'refresh' || httpEquiv === 'content-security-policy') {
      $(el).remove();
    }
  });

  $('link').each((_, el) => {
    const $el = $(el);
    const rel = ($el.attr('rel') || '').toLowerCase();
    const href = $el.attr('href');
    const resolved = safeResolveUrl(href, baseUrl);

    if (resolved && options.shieldEnabled) {
      try {
        const host = new URL(resolved).hostname;
        const matched = matchTrackerHost(host, resolved);
        if (matched) {
          addBlocked(host, resolved, matched.category, `Preload/link to ${matched.reason}`, 8000);
          $el.remove();
          return;
        }
      } catch {
        // ignore
      }
    }

    if (options.lowBandwidth && (rel.includes('icon') || rel.includes('manifest'))) {
      // Low-bandwidth CSP sets img-src 'none' and default-src 'none', so icon
      // and manifest links would only produce CSP violation noise.
      lowBandwidthSavedBytes += 2000;
      $el.remove();
      return;
    }

    if (rel.includes('stylesheet')) {
      if (options.lowBandwidth) {
        lowBandwidthSavedBytes += 18000;
        $el.remove();
      } else if (resolved) {
        $el.attr('href', resolved);
      } else {
        $el.remove();
      }
    } else if (
      rel.includes('prefetch') ||
      rel.includes('preconnect') ||
      rel.includes('pingback') ||
      rel.includes('modulepreload') ||
      // Preloads of scripts/fetches/workers are blocked by the injected CSP
      // (script-src is nonce-only, connect-src is 'none'), so drop them instead
      // of generating console violations. style/image/font preloads may stay.
      (rel.includes('preload') &&
        (options.lowBandwidth ||
          !['style', 'image', 'font'].includes(($el.attr('as') || '').toLowerCase())))
    ) {
      if (rel.includes('preload') && resolved && options.shieldEnabled) {
        try {
          addBlocked(
            new URL(resolved).hostname,
            resolved,
            'Third-Party Scripts',
            'Preload blocked by CSP',
            8000,
          );
        } catch {
          // ignore
        }
      }
      $el.remove();
    } else if (resolved) {
      $el.attr('href', resolved);
    } else if (href) {
      $el.removeAttr('href');
    }
  });

  if (options.lowBandwidth) {
    $('style').remove();
    $('video, audio, source, picture, canvas, svg').each((_, el) => {
      lowBandwidthSavedBytes += 65000;
      $(el).remove();
    });
  } else {
    $('style').each((_, el) => {
      const css = $(el).html() || '';
      $(el).html(sanitizeCssUrls(css, baseUrl));
    });
  }

  $('source').each((_, el) => {
    const $el = $(el);
    const srcset = $el.attr('srcset');
    if (srcset) {
      const resolved = resolveSrcsetAttr(srcset, baseUrl);
      if (resolved) $el.attr('srcset', resolved);
      else $el.removeAttr('srcset');
    }
    const src = $el.attr('src');
    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      if (resolved) $el.attr('src', resolved);
      else $el.removeAttr('src');
    }
  });

  $('video, audio').each((_, el) => {
    const $el = $(el);
    const poster = $el.attr('poster');
    if (poster) {
      const resolved = isSafeImageSrc(poster, baseUrl);
      if (resolved) $el.attr('poster', resolved);
      else $el.removeAttr('poster');
    }
    const src = $el.attr('src');
    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      if (resolved) $el.attr('src', resolved);
      else $el.removeAttr('src');
    }
  });

  $('use, image, input[src]').each((_, el) => {
    const $el = $(el);
    for (const attr of ['href', 'xlink:href', 'src']) {
      const val = $el.attr(attr);
      if (!val || val.trim().startsWith('#')) continue;
      const resolved = isSafeImageSrc(val, baseUrl);
      if (resolved) $el.attr(attr, resolved);
      else $el.removeAttr(attr);
    }
  });

  $('img').each((_, el) => {
    const $el = $(el);
    const rawPrimary = $el.attr('src') || '';
    const rawLazy =
      $el.attr('data-src') || $el.attr('data-original') || $el.attr('data-lazy-src') || '';
    const isTinyPlaceholder = /^data:image\/(gif|svg\+xml)/i.test(rawPrimary.trim());
    const rawSrc = (!rawPrimary || isTinyPlaceholder) && rawLazy ? rawLazy : rawPrimary || rawLazy;
    const width = Number($el.attr('width') || -1);
    const height = Number($el.attr('height') || -1);
    const resolved = isSafeImageSrc(rawSrc, baseUrl);

    let host = baseUrl.hostname;
    if (resolved && resolved.startsWith('http')) {
      try {
        host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
    }

    const isPixel =
      (width >= 0 && width <= 1 && height >= 0 && height <= 1) ||
      (resolved ? Boolean(matchTrackerHost(host, resolved)) : false);

    if (isPixel && options.shieldEnabled) {
      const matched = resolved ? matchTrackerHost(host, resolved) : null;
      addBlocked(
        host,
        resolved || rawSrc || '1x1 tracking pixel',
        matched?.category || 'Social & Pixels',
        matched?.reason || 'Hidden 1×1 tracking pixel removed',
        4200,
      );
      $el.remove();
      return;
    }

    if (options.lowBandwidth) {
      lowBandwidthSavedBytes += 48000;
      const alt = ($el.attr('alt') || '').replace(/\s+/g, ' ').trim();
      if (alt.length >= 3 && alt.length <= 140) {
        $el.replaceWith(`<span class="neel-lb-alt">[Image: ${escapeHtmlText(alt)}]</span>`);
      } else {
        $el.remove();
      }
      return;
    }

    if (resolved) {
      $el.attr('src', resolved);
      $el.attr('referrerpolicy', 'no-referrer');
      $el.attr('loading', 'lazy');
      const srcset = $el.attr('srcset');
      if (srcset) {
        const resolvedSrcset = resolveSrcsetAttr(srcset, baseUrl);
        if (resolvedSrcset) $el.attr('srcset', resolvedSrcset);
        else $el.removeAttr('srcset');
      }
    } else {
      $el.remove();
    }
  });

  $('*').each((_, el) => {
    const $el = $(el);
    const attribs = (el as { attribs?: Record<string, string> }).attribs;
    if (!attribs) return;
    for (const attrName of Object.keys(attribs)) {
      const lower = attrName.toLowerCase();
      if (
        lower.startsWith('on') ||
        lower === 'ping' ||
        lower === 'formaction' ||
        lower === 'srcdoc'
      ) {
        $el.removeAttr(attrName);
        continue;
      }
      if (
        lower === 'xlink:href' ||
        lower === 'href' ||
        lower === 'src' ||
        lower === 'poster' ||
        lower === 'background'
      ) {
        const val = (attribs[attrName] || '').trim();
        if (
          /^(javascript|vbscript):/i.test(val) ||
          /^data:(?!image\/(png|jpeg|jpg|gif|webp|avif);base64,)/i.test(val)
        ) {
          $el.removeAttr(attrName);
          continue;
        }
        if (val && !val.startsWith('#') && !/^https?:\/\//i.test(val) && !/^data:/i.test(val)) {
          const resolved = safeResolveUrl(val, baseUrl);
          if (resolved) {
            $el.attr(attrName, resolved);
          } else {
            $el.removeAttr(attrName);
          }
        }
      }
      if (lower === 'style') {
        const val = attribs[attrName] || '';
        if (/expression\s*\(|javascript\s*:/i.test(val)) {
          $el.removeAttr(attrName);
        } else if (/url\s*\(/i.test(val)) {
          $el.attr(attrName, sanitizeCssUrls(val, baseUrl));
        }
      }
    }
  });

  $('a, area').each((_, el) => {
    const $el = $(el);
    const rawHref = $el.attr('href');
    if (!rawHref || rawHref.trim().startsWith('#')) return;
    const resolved = safeResolveUrl(rawHref, baseUrl);
    if (!resolved) {
      $el.removeAttr('href');
      return;
    }

    let finalHref = resolved;
    if (options.shieldEnabled && options.stripTrackingParams) {
      try {
        finalHref = stripTrackingQueryParams(new URL(resolved), 'link', strippedParams).toString();
      } catch {
        // keep resolved
      }
    }

    $el.attr('href', finalHref);
    $el.attr('rel', 'noopener noreferrer');
    $el.removeAttr('target');
  });

  $('form').each((_, el) => {
    const $el = $(el);
    const method = ($el.attr('method') || 'get').toLowerCase();
    const rawAction = $el.attr('action') || options.finalUrl;
    const resolvedAction = safeResolveUrl(rawAction, baseUrl) || options.finalUrl;
    $el.removeAttr('action');
    if (method === 'get') {
      $el.attr('data-neel-action', resolvedAction);
    }
  });

  const nonce = crypto.randomBytes(16).toString('base64');
  const bridgeToken = crypto.randomBytes(16).toString('hex');

  const cspContent = [
    "default-src 'none';",
    options.lowBandwidth ? "img-src 'none';" : 'img-src https: http: data:;',
    options.lowBandwidth ? "style-src 'unsafe-inline';" : "style-src 'unsafe-inline' https: http:;",
    options.lowBandwidth ? "font-src 'none';" : 'font-src https: http: data:;',
    "media-src 'none';",
    "object-src 'none';",
    "frame-src 'none';",
    "connect-src 'none';",
    "form-action 'none';",
    `script-src 'nonce-${nonce}';`,
  ].join(' ');

  if ($('head').length === 0) {
    $('html').prepend('<head></head>');
  }

  $('head').prepend(
    `<meta charset="utf-8" /><meta name="referrer" content="no-referrer" /><meta http-equiv="Content-Security-Policy" content="${cspContent}" />`,
  );

  let cosmeticRulesInjected = 0;
  if (options.shieldEnabled && options.cosmeticBlocking) {
    cosmeticRulesInjected = COSMETIC_AD_SELECTORS.length;
    $('head').append(
      `<style data-neel-cosmetic="1">${COSMETIC_AD_SELECTORS.join(', ')} { display: none !important; visibility: hidden !important; height: 0 !important; overflow: hidden !important; }</style>`,
    );
  }

  if (options.lowBandwidth) {
    $('head').append(
      `<style data-neel-low-bandwidth="1">html, body { background: #ffffff !important; color: #0f172a !important; font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif !important; font-size: 16px; line-height: 1.65; margin: 0; padding: 0; } body { max-width: 780px; margin: 0 auto; padding: 28px 24px 64px; overflow-wrap: anywhere; } a { color: #3730a3; text-decoration: underline; text-underline-offset: 2px; } h1, h2, h3, h4 { line-height: 1.3; margin-top: 1.4em; color: #0f172a; } pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f5f9; padding: 2px 5px; border-radius: 4px; overflow-x: auto; } pre { padding: 12px; display: block; } blockquote { margin: 1em 0; padding-left: 14px; border-left: 2px solid #cbd5e1; color: #475569; } table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; } th, td { border: 1px solid #e2e8f0; padding: 6px 10px; text-align: left; } .neel-lb-alt { display: inline-block; font-size: 12px; color: #64748b; font-style: italic; margin: 2px 4px; }</style>`,
    );
  } else {
    $('head').append(
      `<style>html { background-color: #ffffff; } body { overflow-wrap: anywhere; } img { max-width: 100%; height: auto; }</style>`,
    );
  }
  $('body').append(
    buildBridgeScript(nonce, bridgeToken, options.finalUrl, {
      blockCanvas: Boolean(options.blockCanvasFingerprint),
      blockAudio: Boolean(options.blockAudioFingerprint),
      blockWebRtc: Boolean(options.blockWebRTCLocalIP),
      gpc: true,
    }),
  );

  const sanitizedHtml = $.html();
  const cleanedHtmlBytes = Buffer.byteLength(sanitizedHtml, 'utf8');
  const blockedExternalBytes = blockedItems.reduce((sum, item) => sum + item.estimatedBytes, 0);
  const estimatedSavedBytes =
    Math.max(0, options.rawBytes - cleanedHtmlBytes) +
    blockedExternalBytes +
    lowBandwidthSavedBytes;

  return {
    kind: 'html' as const,
    title: pageTitle,
    url: options.finalUrl,
    hostname: baseUrl.hostname,
    sanitizedHtml,
    bridgeToken,
    readerArticle,
    shieldReport: {
      blockedItems,
      strippedParams: strippedParams.slice(0, 40),
      strippedCookieHeaders: options.strippedCookieHeaders,
      cosmeticRulesInjected,
      rawHtmlBytes: options.rawBytes,
      cleanedHtmlBytes,
      estimatedSavedBytes,
      fetchDurationMs: options.durationMs,
      httpsSecure: baseUrl.protocol === 'https:',
      upgradedFromHttp: options.upgradedFromHttp,
      shieldPausedForSite: !options.shieldEnabled,
      lowBandwidthMode: options.lowBandwidth,
      finalUrl: options.finalUrl,
    },
  };
}
