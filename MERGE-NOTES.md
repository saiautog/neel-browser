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

## Notes

- `PUBLISHING.md` targets `github.com/saiautog/neel-browser` and requires explicit
  approval before any push/tag/release. No remote was configured here.
- `npm run dev` file-watcher logs EBUSY noise while `cargo build` writes into
  `native-desktop/src-tauri/target/` — cosmetic only; `target/` is gitignored.
- Do not edit the three sibling folders; treat them as frozen reference builds.
