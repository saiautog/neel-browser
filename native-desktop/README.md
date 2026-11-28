# Neel Browser — Native Cross-Platform Desktop Build

Neel Browser uses **Tauri v2 + Rust** bound to each operating system's built-in WebView engine (`Edge WebView2` on Windows, `WKWebView` on macOS, `WebKitGTK` on Linux) rather than shipping a redundant 130 MB Chromium binary. Websites render inline inside the main browser window via async child WebViews (`window.add_child`) with full JavaScript, WebGL, cookies, logins, and real RAM reclamation when tabs sleep or close.

## Native Desktop Capabilities
- **Full Native Web Engine**: Real OS WebViews execute interactive web apps (Gmail, Figma, Notion, YouTube, banking, dashboards) directly from the user's device without proxy walls.
- **State-Preserving Tab Sleep**: Idle tabs release WebView memory while retaining URL, zoom, mute state, and scroll position for a seamless wake.
- **Native Split View**: Renders two live OS child WebViews side-by-side with resizable split geometry and flexible Top/Left/Right/Bottom tab layouts.
- **Custom Tab-Strip Titlebar**: The OS titlebar is hidden; Minimize, Maximize/Restore, Close, and window dragging live directly in the tab strip.
- **Overflow Tab Scrolling**: When tabs exceed the strip width, left/right arrows appear on demand; a click scrolls one tab, while click-and-hold scrolls continuously. They hide at the first and last tab.
- **Per-Tab Audio Muting & Native Zoom**: Mutes HTML5 media and Web Audio API contexts per tab, plus 50%–250% native page zoom (`Ctrl/Cmd +`, `-`, `0`).
- **Native Downloads, Live Titles & Tab Routing**: Saves files safely to the OS Downloads folder, syncs live `document.title` updates, and routes `target="_blank"` / `window.open()` links into Neel tabs.
- **Built-in Neel Shield & Private Tabs**: Blocks tracker/ad hosts, injects cosmetic ad hiding, strips tracking parameters, supports isolated incognito WebViews, and clears browsing data on Session Burn.
- **Manual Release Updates**: Settings → Desktop App checks `saiautog/neel-browser` GitHub Releases and opens the release page in your default browser. No signing certificate or private update feed is required; publish a GitHub release with the workflow artifacts to enable notices.

## Footprint

Measure installer size, installed size, and memory for every release. Reference Windows build:

- **NSIS installer**: 3.31 MiB
- **Installer SHA-256**: `EDF14882F3E9972FB753773687AAE10706BA876A31D0F60B6185253E38546434`
- **Portable executable**: 3.51 MiB
- **Portable SHA-256**: `53D8BEC553743FE53F55D7238C84F948895F3F01B50302879A775FD38359425F`
- **One `example.com` tab**: about 95 MB private memory across 7 processes

Representative comparison on `example.com`, using isolated profiles:

- **Neel Browser**: about 95 MB private memory
- **Google Chrome**: about 189 MB private memory
- **Microsoft Edge**: about 282 MB private memory

These are approximate measurements and will vary by machine, profile, extensions, and page content.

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
