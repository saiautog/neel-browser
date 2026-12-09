# Merge notes — ashared-neel-browser

This folder is the final, canonical build of **Neel Browser** (merged as
v1.0.0 on 2026-12-03; the working tree is now v1.1.0).

## Provenance

Created 2026-12-03 by merging the three parallel agent builds that lived
alongside this folder in `C:\AI\AAASharedBuild\neel-browser`:

| Source folder | Role in merge |
| --- | --- |
| `kilo-neel-browser/neel-browser-main` | **Base of the merge.** File-level superset of antigravity; adds hooks (`useWorkspaces`, `useSplitView`, `useDownloads`, `useTabZoom`, `useNativeCapabilities`, `useStatusNotice`), Vitest UI tests, ESLint/Prettier, README, 25 Tauri commands (child tabs, queued downloads, download-folder get/set/pick, `native_capabilities`), and `tauri-plugin-dialog` + `ureq` in the Rust shell. |
| `antigravity-neel-browser/neel-browser-main` | Reference. Verified via normalized line-diff that kilo only **adds** vs antigravity (search-engine tagging + reroute notices, download event handling, capability bridge); nothing was lost. Kept as read-only reference. |
| `opencode-neel-browser/neel-browser-main` | Reference. Original monolith (single `server.ts`/`App.tsx`/`lib.rs`); fully superseded by the modular kilo build. Kept as read-only reference. |

Excluded from the copy: `node_modules/`, `dist/`, `native-desktop/src-tauri/target/`,
`NeelBrowser-Portable.exe`, `prod-run.log` (all regenerated locally).

## Verification performed in this folder (2026-12-03)

- `npm ci` — 345 packages, 0 vulnerabilities
- `npm run lint` (tsc --noEmit) — pass
- `npm run lint:eslint` — pass
- `npm run format:check` (prettier) — pass
- `npm test` (node:test) — 12/12 pass
- `npm run test:ui` (vitest) — 10/10 pass
- `npm run build` (vite) — pass, `dist/` produced (~410 kB JS, 114 kB gzip)
- `npm run dev` smoke test — server on http://127.0.0.1:3000; `/` serves the app;
  `/api/browse?url=https://example.com` returns sanitized HTML with CSP + shield report;
  private search falls back to Wikipedia with a notice when DuckDuckGo is unreachable
- `cargo build --release` in `native-desktop/src-tauri` — pass in 3m42s,
  produced `target/release/neel-browser.exe` (~5.2 MB)

## User-level testing (2026-12-04)

Web mode driven as a user in a real browser against `npm run dev`:
navigation, private search with engine rerouting, bookmarks, history,
settings (theme/shield/search engine/update check), split view, workspaces
(create/switch), shield/memory/downloads popovers, downloads API, tab mute,
zoom shortcuts, `/` focus, Alt+T, private tabs, reader view, YouTube
tracker-free view, burn session (verified it wipes tabs+history). Final sweep:
zero console errors, zero failed requests.

Bugs found and fixed:
1. Low-bandwidth mode kept `<link rel=icon/manifest>` in sanitized HTML while
   CSP set `img-src 'none'`/`default-src 'none'` -> CSP console errors on every
   page. Sanitizer now strips them in low-bandwidth mode.
2. Normal mode kept `<video>/<audio>/<source>` and CSP-blocked preloads
   (`as=script/fetch`) which `media-src 'none'`/nonce-only `script-src` block
   anyway -> console noise. They are now removed and counted in the shield
   report (new `Media` category in `TrackerCategory`).
3. `native-desktop/scripts/smoke-test.ps1` clicked the address bar at a
   hardcoded `windowTop+100`px, which misses the bar depending on window
   position (0/10 pass). Rewritten to locate the "Address and search bar" edit
   via UI Automation (cached element + rectangle, clipboard readback, retries,
   stale-instance cleanup, warm-up navigation). Now 10/10 URLs pass
   (neel://newtab/settings/bookmarks/history/downloads + example.com,
   wikipedia.org, github.com, google.com, youtube.com) against the freshly
   built `neel-browser.exe`.
4. `test-tab-arrows.ps1` assumed one scroll click can never reach the end;
   with a wide window that is legitimate. The harness now pins a 900px window
   first. Passes all 4 stages.

Tests: 14/14 node:test, 10/10 Vitest UI, tsc/eslint/prettier clean.

## Download manager + configurable tab width (2026-12-04)

Added Chrome-style downloads in both modes and a user-settable minimum tab width.

Downloads (web + native):
- Progress bar with percent, received/total, and live speed; pause/resume/cancel.
- Dangerous-file blocking with a "Keep anyway" confirmation (executables/scripts
  by extension and content type; archives are warnings). Classification is
  mirrored in `server/downloadGuard.ts` and `native-desktop/src-tauri/src/downloads.rs`.
- Optional "ask where to save" (File System Access API in web mode, native save
  dialog in desktop mode) and a configurable default download folder in native
  mode (the chosen folder is remembered across restarts).
- Optional "open when complete" (`autoOpenDownloads`).
- Web mode streams `/api/download` (Range-aware 206 passthrough / local slicing,
  metadata probe via `?meta=1`, 403 + danger JSON for blocked files).
- Native mode cancels WebView2 http/https downloads and runs them in a Rust
  thread (ureq) with progress events, pause via Condvar, cancel deletes the
  partial file, and a `downloaded_paths` allow-list for open/reveal.
- Downloads persist with the rest of the session but never in private sessions
  (`useBrowserStorage`).

Tabs:
- New `minTabWidthPx` setting (100-240 px, default 150) in Settings > Tabs; the
  top strip keeps tabs at least that wide and scrolls horizontally instead of
  shrinking below it.

Fixes:
- Added the download/folder commands to the Tauri ACL (`build.rs` app manifest +
  `capabilities/default.json`); previously `get_download_folder` and
  `pick_download_folder` were denied at runtime ("not allowed by ACL").
- `/api/download` now returns 416 for unsatisfiable ranges instead of 502, and
  the web downloader treats a 416 as already-complete.
- The streaming download path no longer attaches a `data` listener to the
  upstream response (it switched the stream to flowing mode and silently dropped
  small bodies, causing `ERR_CONTENT_LENGTH_MISMATCH`). A backpressure-aware
  Transform enforces the size cap instead.
- Removed the intrusive first-run "choose a download folder" dialog; the chosen
  folder is remembered across restarts and changed from Settings/Downloads.

Verification:
- `npx tsc --noEmit`, `npm test` (22/22), `npm run test:ui` (10/10), `eslint`,
  `prettier --check`, and `vite build` all pass.
- `cargo test --release --lib` (16/16) and `cargo build --release` pass.
- `/api/download` checked live: `?meta=1` returns name/type/size; `Range: bytes=0-9`
  -> 206 with `Content-Range`; `.exe` -> 403 with danger JSON; `confirm=1` -> 200
  attachment; out-of-range -> 416.
- Web UI driven end to end: a 351 B zip and a 602 KB `.exe` completed (the `.exe`
  was blocked with "Blocked for safety", then "Keep anyway" downloaded it); a
  100 MB file paused at 13.11 MB, resumed and reached 24.73 MB before Cancel
  (progress, percent and speed all updated).
- Native mode driven end to end (`native-desktop/scripts/test-native-download.ps1`):
  navigating to a zip URL downloaded it through the Rust manager into the
  Downloads folder (351 B, correct Content-Disposition name); navigating to a
  `.exe` URL was blocked and wrote no file, with the app staying alive
  (`native-desktop/scripts/test-native-danger.ps1`).

## Follow-up: no-caveats pass (2026-12-05)

Closed every caveat left from the download work — and one serious build bug the
verification uncovered:

- **Release exe was not self-contained (critical fix).** A plain
  `cargo build --release` produced an app whose UI loaded from
  `build.devUrl` (`http://localhost:3000`) instead of the embedded dist,
  because the `custom-protocol` feature was not enabled. Everything looked fine
  while the dev server ran; after it stopped, the native app launched into a
  WebView2 error page with no UI. Fixed by adding `custom-protocol` to the
  tauri features in `native-desktop/src-tauri/Cargo.toml`; the exe now embeds
  and serves `dist` with no dev server required.
- **Cookie forwarding (native downloads).** The Rust manager reads the WebView2
  cookie jar (`Webview::cookies_for_url`) for the requesting tab and sends it
  as the `Cookie` header on both the probe and the transfer, so downloads from
  logged-in sessions work in desktop mode. Verified three ways: unit tests
  (header building + a loopback HTTP server proving the cookie reaches the
  wire) and end-to-end (page sets a cookie, attachment download echoes it back:
  `neelcookie=e2e_ok` round-trips via `cdp-cookie-test.mjs` +
  `test-loopback-server.js`).
- **"Open file"/"Show in folder" across restarts.** The downloaded-path
  allow-list was previously session-only, so files saved outside the default
  folder (via "ask where to save") could not be opened after an app restart.
  It is now persisted to `downloaded-paths.json` in the app data dir (500-entry
  cap) and restored at startup. Private downloads are never recorded.
- **Phantom "Failed" item.** Cancelling WebView2's own transfer (we take over
  http/https downloads) made WebView2 report `Finished { success: false }`,
  which surfaced as a bogus "Failed" entry next to every download. The takeover
  is now recorded in `suppressed_webview_downloads` (60 s TTL) and the matching
  failure event is skipped.
- **Debug builds fixed.** `cargo build` (dev profile) previously died in
  `ring` with MSVC C1056 (compiler out of heap space). `[profile.dev]
  debug = "line-tables-only"` keeps line-table backtraces without the heap
  blow-up; `cargo build` now completes.
- **Native pause/resume/cancel clicked through for real.** Driven over the
  WebView2 DevTools protocol (`cdp-controls-test.mjs`, launched with
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, UI
  throttled download from `test-loopback-server.js`): Pause shows Resume and
  the file stops growing on disk (3,809,280 -> 3,809,280 bytes over 4 s),
  Resume grows it again (-> 14.6 MB), Cancel marks the item "Cancelled" and
  removes the partial file. The downloads popover showed exactly one item (no
  phantom). UIA-based driving proved unreliable on this machine (suspended
  accessibility trees for occluded windows, clipboard/SendKeys races), so the
  CDP path is the maintained harness.

`cargo test --release --lib` is now 18/18 (was 16).

Packaging (`native-desktop/scripts/build-windows.ps1`):
- `-Portable` copies the release exe to `NeelBrowser-Portable.exe`
  (the smoke-test default target); `-Bundle` produces the NSIS installer.
- The Tauri CLI is not a repo dependency (npm ERESOLVE with the existing tree),
  so invoke it via `npx -y @tauri-apps/cli@2 build [--no-bundle|--bundles nsis]`
  from `native-desktop/`. (Superseded 2026-12-08 — see "Dependency cleanup"
  below: the CLI is materialized by `npm ci` in `native-desktop/` and invoked
  as `npx --no-install tauri`.) Both artifacts were built and the portable exe passed
  the 10/10 smoke test: `NeelBrowser-Portable.exe` and
  `src-tauri/target/release/bundle/nsis/Neel Browser_1.0.0_x64-setup.exe`.

## Toolbar/menu pages open in their own tab (2026-12-06)

User feedback: the Bookmarks/Downloads toolbar buttons and every Browser-menu
item (Bookmarks, History, Downloads, Settings) replaced the current tab. Now
`handleOpenInternalRoute` (App.tsx) opens internal pages in a new tab; an
untouched New Tab is still navigated in place instead of being duplicated.
The downloads popover's "View all downloads" uses the same path. Also gave
"Open file" its own icon (File) — it previously matched "Show in folder"
(FolderOpen). Verified live over CDP (`cdp-toolbar-test.mjs`): bookmarks,
history, downloads and settings each add a tab while the original page
stays; the two download action icons differ.

## Find in page + clean links + tab management (2026-12-08)

New user-facing features, all session-only unless noted:

- **Find in page (Ctrl+F).** A floating find toolbar appears over the active
  web tab (not internal pages) with next/prev match cycling and an "N of M"
  counter. Web mode posts `neel:find` into the sanitized iframe
  (`server/sanitizer.ts`) which highlights matches with `<mark>` elements and
  posts `neel:find-stats` back; native mode invokes the new `find_in_page`
  Tauri command, which runs a tree-walker highlight script in the WebView2 and
  emits `neel:find-stats`. `SandboxedViewport` and `TabViewport` are now
  `forwardRef` components exposing `find(...)`. Closing find or switching tabs
  clears the highlights.
- **"Copy clean link".** `stripTrackingParamsFromUrl` (mirrors the Shield's
  tracking-param list) strips utm_* and known click-tracking params from the
  active tab's URL and copies it to the clipboard, available in the Browser
  menu (web mode only). Covered by `tests/url-utils.test.ts` (7 tests).
- **Closed-tab reopen (Ctrl+Shift+T).** Session-only stack of the 20 most
  recently closed tabs; restores URL, title, history, mute/pin, workspace and
  privacy. Navigates in place if a New Tab is untouched.
- **Duplicate tab** (Tab context menu) and **Sleep other tabs** (Tab context
  menu; pins and internal tabs are skipped).
- **Address-bar suggestions.** Local bookmarks-first, then recent-history
  suggestions in the CommandBar with keyboard navigation (ArrowUp/Down,
  Enter, Escape). Pure client-side; no network.
- Native `find_in_page` command registered in `lib.rs`; `NativeFindStatsEvent`
  added to `state.rs`; `findInPage`/`listenNativeFindStats` added to
  `tauriBridge.ts`. Removed a redundant duplicate `NativeDownloadMeta`
  declaration in `tauriBridge.ts` (interfaces merge but the subset was unused).

Bugs caught and fixed during this work:
- **CSP blocked Tauri IPC (native find-in-page stats).** The shell's CSP in
  `tauri.conf.json` was `connect-src 'self' https:`, which blocked Tauri's
  `ipc.localhost` bridge, so `event.listen('neel:find-stats')` never fired.
  Added `http://ipc.localhost` to connect-src.
- **find_in_page denied by Tauri ACL.** The command was missing from the app
  manifest (`build.rs`) and capabilities (`capabilities/default.json`), so
  invocation returned "not allowed by ACL". Added `find_in_page` to both plus
  the `allow-find-in-page` permission (mirrors how download commands were added
  earlier).
- **find_in_page always reported zero matches.** The highlight script returned
  `JSON.stringify({count, active})` (a string), which WebView2 re-serializes as
  JSON (double-encoding), so `parse_find_stats` received a JSON string and
  `.get("count")` returned null. Made `parse_find_stats` unwrap one layer of
  double-encoding.

Verification: `tsc --noEmit`, `eslint`, `prettier --check` clean; `npm test`
28/28, `npm run test:ui` 10/10, `vite build` pass; `cargo check` (dev profile)
pass; CDP end-to-end feature suite 6/6 pass (navigate, autocomplete, find in
page, duplicate tab, sleep other tabs, copy clean link).

## Dependency cleanup (2026-12-08)

- **Root `esbuild` devDependency removed.** It was unused (no source file
  imports esbuild; `tsx` and `vite` bring their own) and pinned 0.25.x at the
  tree root, which could never satisfy Vite 8's `peerOptional esbuild@^0.27 ||
  ^0.28`. That single pin was the entire reason `npm ci` required
  `--legacy-peer-deps` (the lockfile was permanently "invalid" without it) and
  why installing anything new at the root died with ERESOLVE.
- `npm ci` now works with no flags (345 packages, 0 vulnerabilities); esbuild
  0.28.2 dedupes cleanly for both `vite` and `tsx`. READMEs updated to drop the
  flag.
- **The Tauri CLI is a real dependency again.** `npm ci` in `native-desktop/`
  materializes `@tauri-apps/cli` 2.12.6 from its own lockfile, and
  `build-windows.ps1`'s `npx --no-install tauri build` resolves it locally —
  no more `npx -y` fallback needed.

## Shield list expansion (2026-12-09)

- Merged Peter Lowe's ad/tracking server list (https://pgl.yoyo.org/adservers,
  3,520 hostnames, as bundled by Obscura in `crates/obscura-net/src/pgl_domains.txt`)
  into `shared/shield-rules.json`: 3,401 new hostnames after removing 119 already
  covered by the curated groups. Classified into Analytics/Advertising/
  Social & Pixels groups with the reason string naming the source.
- The list has no explicit OSI license; it is a free community list that asks for
  attribution/support (Patreon). Keep the reason-string attribution if it is
  redistributed, and check pgl.yoyo.org's policy before commercial publication.
- `server/shield.ts` now matches via a suffix map (same semantics as the Rust
  shield) instead of one multi-thousand-alternative RegExp per group.

## Proxy support (2026-12-09)

- New Settings > Privacy option "Use proxy" with a proxy URL (http, https,
  socks4, socks5). Web mode: the URL travels per request, is validated in
  `server.ts`, and `server/network.ts` uses proxy agents (the pinned-lookup
  SSRF guard applies to direct connections; with a proxy the destination is
  still resolved and checked first, but the proxy resolves it again);
  downloads honor it too. Direct connections are unchanged.
- Native mode: child webviews receive `--proxy-server` through WebView2
  additional browser args (best effort - WebView2 shares one browser process,
  so a restart may be required), and the Rust download manager (probe and
  transfer) uses ureq's proxy support.

## Fingerprint protection (2026-12-09)

- The canvas/WebRTC "protections" were no-ops (passthrough wrappers that never
  touched the fingerprinting APIs) and the canvas toggle was enforced nowhere.
- Real protections now apply in both modes when the Settings toggles are on:
  canvas farbling (per-session noise on toDataURL/toBlob/getImageData instead of
  blanking, so charts keep working), audio-analyser noise (new
  "Block audio fingerprinting" toggle), and WebRTC ICE-candidate / local-SDP
  private-address scrubbing.
- Web mode reads the toggles per request (canvas/audio/webrtc query params into
  the sanitizer bridge); native mode mirrors them in PrivacySettings and the
  child-webview init script.

## Notes

- Native downloads use a Rust HTTP client (ureq) so they can report progress and
  pause/resume; WebView2's own download is cancelled for http/https. The client
  forwards the page Referer and a browser User-Agent, and (since 2026-12-05, see
  "Follow-up: no-caveats pass" above) also the WebView cookie jar for the
  requesting tab, so downloads from logged-in sessions work in native mode.
- `PUBLISHING.md` targets `github.com/saiautog/neel-browser` and requires explicit
  approval before any push/tag/release. Origin was configured and `main` force-pushed
  on 2026-12-08 (with user approval), replacing the remote's stale 2026-11-28 snapshot
  whose only real change (the `tauri` npm script) was already in this history.
  Working tree version is 1.1.0; tagging `v*` and publishing a release still require
  explicit approval and would trigger `.github/workflows/release-installers.yml`.
- `npm run dev` file-watcher logs EBUSY noise while `cargo build` writes into
  `native-desktop/src-tauri/target/` — cosmetic only; `target/` is gitignored.
- The three sibling reference builds (kilo/antigravity/opencode) were kept as
  frozen references at merge time and have since been removed; this folder
  (`ashared-neel-browser`) is the only build and the single source of truth.
