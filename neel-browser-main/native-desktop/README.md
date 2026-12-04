# Neel Browser — Native Cross-Platform Desktop Build

Neel Browser uses **Tauri v2 + Rust** bound to each operating system's built-in WebView engine (`Edge WebView2` on Windows, `WKWebView` on macOS, `WebKitGTK` on Linux) rather than shipping a redundant 130 MB Chromium binary. Websites render inline inside the main browser window via async child WebViews (`window.add_child`) with full JavaScript, WebGL, cookies, logins, and real RAM reclamation when tabs sleep or close.

## Native Desktop Capabilities
- **Full Native Web Engine**: Real OS WebViews execute interactive web apps (Gmail, Figma, Notion, YouTube, banking, dashboards) directly from the user's device without proxy walls.
- **State-Preserving Tab Sleep**: Idle tabs release WebView memory while retaining URL, zoom, mute state, and scroll position for a seamless wake.
- **Native Split View**: Renders two live OS child WebViews side-by-side with resizable split geometry and flexible Top/Left/Right/Bottom tab layouts.
- **Custom Tab-Strip Titlebar**: The OS titlebar is hidden; Minimize, Maximize/Restore, Close, and window dragging live directly in the tab strip.
- **Overflow Tab Scrolling**: When tabs exceed the strip width, left/right arrows appear on demand; a click scrolls one tab, while click-and-hold scrolls continuously. They hide at the first and last tab.
- **Per-Tab Audio Muting & Native Zoom**: Mutes HTML5 media and Web Audio API contexts per tab, plus 50%–250% native page zoom (`Ctrl/Cmd +`, `-`, `0`).
- **Native Downloads, Live Titles & Tab Routing**: Saves files safely to the OS Downloads folder, tracks download status/history in the toolbar and `neel://downloads` (`Ctrl/Cmd+J`), opens files or reveals them in the OS file manager, syncs live `document.title` updates, and routes `target="_blank"` / `window.open()` links into Neel tabs.
- **Built-in Neel Shield & Private Tabs**: Best-effort blocking of tracker/ad hosts, cosmetic ad hiding, and tracking-parameter stripping, plus isolated incognito WebViews and full browsing-data clearing on Session Burn. Because OS WebViews expose no stable subresource-request hook, a small number of static third-party resources may load before filtering runs (see Known Limitations).
- **Manual Release Updates**: Settings → Desktop App checks `saiautog/neel-browser` GitHub Releases and opens the release page in your default browser. No signing certificate or private update feed is required; publish a GitHub release with the workflow artifacts to enable notices.

## Footprint

Measure installer size, installed size, and memory for every release. Reference Windows build:

- **NSIS installer**: 4.09 MiB
- **Installer SHA-256**: `85EC70CE13E7C9B32B9F159B75BD2D87D6262CF2E0890970298B4A00647F442A`
- **Portable executable**: 5.6 MiB
- **Portable SHA-256**: `88FBD0F5606AA3245012861CA9CE02C61A24DEAAA9E24F88B662C3C47A1BF2B3`
- **One `example.com` tab**: about 95 MB private memory across 7 processes

Representative comparison on `example.com`, using isolated profiles:

- **Neel Browser**: about 95 MB private memory
- **Google Chrome**: about 189 MB private memory
- **Microsoft Edge**: about 282 MB private memory

These are approximate measurements and will vary by machine, profile, extensions, and page content.

## Cross-platform acceptance checklist

Windows is validated. macOS and Linux installers are produced by CI but still need a real-device pass. On each platform, verify:

- [ ] App launches and the window controls render (macOS uses the native traffic-light buttons).
- [ ] A real page (e.g. `https://example.com`) loads in a native child WebView with working JavaScript.
- [ ] HTTPS-Only upgrade prompt appears for an `http://` URL, and "Continue to HTTP Anyway" works.
- [ ] A target=_blank link opens a new native tab in the same workspace.
- [ ] Tab sleep/wake preserves scroll position and page state.
- [ ] Session Burn clears native browsing data (cookies, cache, storage) and resets the workspace.
- [ ] Downloads complete and "Show in Folder" reveals the file (platform file manager).
- [ ] Neel Shield blocks a known tracker host and the cosmetic filter hides ad slots.

## Platform capabilities

The shell reports per-platform capabilities via the `native_capabilities` command, and the UI degrades gracefully:

| Capability | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Native download events | yes | no | no |
| Per-tab zoom | yes | yes | best-effort |
| Private/incognito tabs | yes | yes | no (falls back to standard tab with a notice) |
| Child WebViews | yes | yes | yes (least mature) |

Unsupported features surface a message instead of failing (e.g. zoom on Linux, downloads on macOS/Linux).

## Smoke test

`scripts/smoke.sh <binary>` launches the built app headlessly (under `xvfb` on Linux) and fails if it exits within 8 seconds. CI runs it on Linux and macOS via `.github/workflows/native-smoke.yml` (non-blocking while the platform matrix is validated).

## Known Limitations

- Neel Shield blocks tracker navigations and JavaScript-initiated requests, but OS WebViews do not expose a stable subresource request hook; a small number of static third-party resources may be fetched before page-script filtering runs.
- Tauri child WebViews currently require the `unstable` feature. Windows is validated; macOS and Linux installers are produced by CI and still need real-device acceptance testing.

Platform targets for future releases:

- **macOS (`Neel Browser_1.0.0_universal.dmg`)**: target ~6.1 MB installer · ~16 MB installed
- **Linux (`Neel Browser_1.0.0_amd64.AppImage` / `.deb`)**: target ~4.8 MB installer · ~14 MB installed
- **Idle RAM with inactive tab hibernation**: target ~45–75 MB

## Local Build Prerequisites
1. Install [Rust](https://rustup.rs/) current stable (`1.90+`) and Node.js (`20.19+` or `22.12+`, required by Vite 8).
2. On Windows, install Visual Studio Build Tools with the MSVC C++ workload and the WebView2 Runtime.
3. On Linux, install WebKitGTK headers:
   ```bash
   sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
   ```
4. Build the web UI and native installer for your current OS. Use the lockfiles for reproducible builds:
   ```bash
   npm ci --legacy-peer-deps
   npm run build
   node native-desktop/scripts/generate-icons.mjs
   cd native-desktop && npm ci --legacy-peer-deps && npm run build
   ```

On Windows, `npm run build` and `npm run build:portable` remap local source paths to portable `/workspace` and `/cargo/registry` prefixes, so release binaries do not embed developer machine paths.

## Windows Smoke Test

After producing `NeelBrowser-Portable.exe` in the repository root, run the repeatable UI smoke test:

```powershell
cd native-desktop
npm run test:smoke
```

It launches the built browser, navigates through internal routes and major public sites, confirms each URL reaches the address bar and is reflected after load, then closes the browser plus its WebView2 child processes afterward. Pass custom URLs with `-Urls`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/smoke-test.ps1 -Urls https://example.com,neel://settings
```

To verify tab overflow arrows, open enough tabs to overflow and confirm the arrows appear and disappear at both ends:

```powershell
npm run test:tab-arrows
```

For large-scale validation, supply a plain-text URL list (one HTTPS URL per line) and run the stress harness. It retries each URL once, records address mismatches, stale addresses, scheme downgrades, crashes, and memory/process growth, and classifies canonical redirects separately from real failures:

```powershell
$zip = Join-Path $env:TEMP 'tranco-top-1m.zip'
$folder = Join-Path $env:TEMP 'tranco-top-1m'
$urls = Join-Path $env:TEMP 'neel-stress-urls.txt'
Invoke-WebRequest 'https://tranco-list.eu/top-1m.csv.zip' -OutFile $zip
Expand-Archive $zip $folder -Force
Get-Content (Join-Path $folder 'top-1m.csv') -TotalCount 1000 |
  ForEach-Object { $domain = ($_ -split ',', 2)[1]; "https://$domain/" } |
  Set-Content $urls
npm run test:stress -- -UrlsFile $urls -LoadWaitSeconds 1
```

Run the URL/UI edge-case suite for unsafe schemes, private addresses, ports, fragments, unicode hosts, many tabs, split view, private tabs, mute, zoom, and session burn:

```powershell
npm run test:edge
```

## Automated Cross-Platform Release (.exe + .dmg + .AppImage/.deb)
Push this project to GitHub and trigger the included `.github/workflows/release-installers.yml` workflow (or push a tag like `git tag v1.0.0 && git push --tags`) to generate downloadable installers for Windows, macOS, and Linux automatically.
