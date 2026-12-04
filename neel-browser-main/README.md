# Neel Browser

An ultra-lightweight, privacy-first web browser workspace with live tracker
stripping, private search, reader mode, split view, and one-click session burn.

Neel Browser is deliberately small: the Windows installer is ~3.3 MB and an idle
window with one inactive tab stays in the tens of megabytes rather than the
hundreds a full Chromium fork consumes.

## Two rendering modes

Neel ships one React UI with two interchangeable engines behind it. The active
mode is detected at runtime (`isNativeTauri()`), so the same frontend works both
in a plain browser tab and inside the native desktop shell.

| Mode | Where it runs | How pages render | Best for |
| --- | --- | --- | --- |
| **Web mode** | `server.ts` (Express + Vite) | The server fetches the page, strips scripts/trackers, injects a strict CSP, and the UI renders the sanitized HTML in a sandboxed frame. | Reading, feeds, JSON, images, search, and privacy-sensitive browsing. |
| **Native mode** | `native-desktop/` (Tauri v2 + Rust) | OS-native child WebViews (WebView2 / WKWebView / WebKitGTK) render real pages with full JavaScript, logins, and media. | Interactive web apps (Gmail, Figma, Notion, YouTube, banking, dashboards). |

Web mode is a privacy/read-oriented proxy: because it removes all page
JavaScript, heavy single-page apps only work fully in native mode. Native mode
uses the operating system's own WebView, so it behaves like a normal browser
while keeping the shield and session controls.

## Features

- Workspaces with per-workspace tabs and remembered active tab
- Split view with a draggable, keyboard-accessible divider
- Automatic tab sleeping to reclaim memory, with state-preserving wake
- Per-tab audio muting and native zoom (50%–250%)
- Reader mode and a low-bandwidth text-only mode
- Private search (DuckDuckGo HTML, with a Wikipedia fallback) and a
  tracker-free YouTube catalog view
- Bookmarks, history, and downloads (including `neel://` internal pages)
- Session burn: clears tabs, workspaces, history, bookmarks, downloads,
  settings, caches, and native browsing data in one action

## Architecture

```
server.ts               Express host: /api/browse, /api/download, Vite middleware
server/                 network (SSRF-safe fetch), sanitizer, shield, reader, search, youtube
src/                    React 19 + Tailwind 4 frontend
  App.tsx               top-level orchestration (tabs, workspaces, split, popovers)
  hooks/                useBrowserStorage, useNativeSync, useBrowserShortcuts
  components/           tab strip, command bar, popovers, internal pages, views
  utils/                browserHelpers, tauriBridge, updates
shared/                 shield-rules.json (single source of truth for TS + Rust)
native-desktop/         Tauri v2 + Rust shell (see its README)
tests/                  node:test suites for helpers, shield/network, shared rules
```

The shield rules in `shared/shield-rules.json` are compiled into both the
TypeScript server (`server/shield.ts`) and the Rust shell
(`native-desktop/src-tauri/src/shield.rs` via `include_str!`), so web and native
modes block the same hosts and strip the same tracking parameters.

## Development

Prerequisites: Node.js 20.19+ or 22.12+ (required by Vite 8).

```powershell
npm ci --legacy-peer-deps
npm run dev        # tsx server.ts, with Vite middleware on http://127.0.0.1:3000
```

`HOST` and `PORT` are configurable via `.env` (see `.env.example`). The server
binds to loopback only by default.

## Build

```powershell
npm run build      # vite build -> dist/
npm run preview    # preview the production build
npm run lint       # tsc --noEmit (type check)
```

## Test

```powershell
npm test           # node:test suites (helpers, shield/network, shared rules)
npm run test:ui    # Vitest + Testing Library hook smoke tests (tabs/workspaces/split)
npm run test:all   # both
```

The native shell has its own Windows smoke/stress/edge harnesses; see
`native-desktop/README.md`.

## Native desktop app

See [`native-desktop/README.md`](native-desktop/README.md) for the Tauri build,
footprint measurements, and the cross-platform release workflow.

## Publishing

See [`PUBLISHING.md`](PUBLISHING.md). Pushing a `v*` tag triggers
`.github/workflows/release-installers.yml`, which builds Windows, macOS, and
Linux installers as a draft GitHub release.

## Known limitations

- **Web mode does not execute page JavaScript.** Sites that require client-side
  rendering only work in native mode.
- **The native shield is best-effort.** It blocks tracker navigations and
  JavaScript-initiated requests and hides cosmetic ad elements, but OS WebViews
  do not expose a stable subresource-request hook, so a small number of static
  third-party resources may load before page-script filtering runs. Treat it as
  a strong privacy aid, not a guarantee.
- **Native child WebViews require Tauri's `unstable` feature.** Windows is
  validated; macOS and Linux installers are produced by CI and still need
  real-device acceptance testing.