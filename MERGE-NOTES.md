# Merge notes — ashared-neel-browser

This folder is the final, canonical build of **Neel Browser v1.0.0**.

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

- `npm ci --legacy-peer-deps` — 345 packages, 0 vulnerabilities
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

## Notes

- `PUBLISHING.md` targets `github.com/saiautog/neel-browser` and requires explicit
  approval before any push/tag/release. No remote was configured here.
- `npm run dev` file-watcher logs EBUSY noise while `cargo build` writes into
  `native-desktop/src-tauri/target/` — cosmetic only; `target/` is gitignored.
- Do not edit the three sibling folders; treat them as frozen reference builds.
