# Conformance — Muse OS (Hermes build)

Upstream spec: `SPEC.md` / `BUILD.md` tag **1.0.0** (files at repo root, never edited by this build).
This document maps the spec to the implementation and states what is **Phase 1** vs deferred.

## Layout

```
app/server/   server actions (Node, no dependencies)
  config.mjs   instance config (personal values live in DATA_DIR, not the repo)
  auth.mjs     owner passphrase (scrypt) + session cookie + login rate limit
  audit.mjs    audit.ndjson — actions, targets, results; never contents
  store.mjs    virtual workspace v:/ — path safety, list/search/sort, mkdir/touch,
               rename, copy/move with collision modes, version bookkeeping
  uploads.mjs  chunked uploads — blocklist, content sniffing, quota, atomic commit
  settings.mjs persisted settings + validation (rejects invalid, keeps previous)
  layout.mjs   desktop icon positions + pinned dock apps (server-side state)
  status.mjs   /proc + statfs readers (CPU/mem/uptime/storage)
  terminal.mjs tokenised allowlisted command interpreter (English-only; never a shell),
               sessions (cwd + capped history) persisted in terminal.json
  wallpapers.mjs  custom wallpaper store (content-sniffed PNG/JPEG/WebP/GIF ≤ 8 MiB)
  server.mjs   routes, owner gate, rate limit, CSP, static frontend
app/web/      frontend (vanilla ES modules; nothing external)
  index.html · css/app.css · js/{api,icons,wm,ui,files,preview,settings,terminal,editor,system,main}.js
  assets/fonts (Geist, Geist Mono woff2) · assets/wallpapers (5 svg presets)
  vendor/editor/  built Monaco 0.58 + monaco-vim bundle (muse-editor.js/css, 5 workers,
                  codicon font) — rebuilt with `npm run build:editor`
scripts/editor-entry.js · scripts/build-editor.mjs   vendor bundle entry + esbuild build
tests/acceptance.mjs   160-check harness: launch temp instance, exercise actions + security
```

Data lives outside the repo at `~/.local/share/muse-os` (override: `MUSE_DATA_DIR`):
`config.json`, `auth.json`, `owner-passphrase.txt` (0600), `settings.json`,
`layout.json`, `audit.ndjson`, `workspace/` (`v:/`), `uploads/`.

## Phase status

| Phase (BUILD §4) | Scope | Status |
|---|---|---|
| **Phase 1** | shell + WM, Files (browse/list/grid/sort/search/rename/copy/move/create), upload (picker + drag-drop, quota + type checks), Preview (image/PDF/text), owner check on every action, audit log, appearance settings subset | **built** |
| **Phase 2** | Terminal (English-only allowlist, multiple sessions, cwd + history server-side), Monaco 0.58 + monaco-vim bundle local (tabs, Vim, conflict-safe save, drafts), file-type routing from Files and Terminal, editor/terminal settings, `POST /api/fs/write` with version check | **built** |
| **Phase 3** | System app (CPU/memory/storage/uptime cards, 60-sample charts, meter bars, storage breakdown + largest files), complete Settings (Storage panel, audit viewer, custom wallpaper upload/delete, About disclosures), Recent location, layout restore (Files path/view · Terminal session · Editor tabs), status-summary meters + quick actions + trash chip, a11y pass (dialog focus trap/restore, long-press context menus), mobile bottom-sheet dialogs | **built** |
| Phase 4 | Trash, download, ZIP export, Markdown preview, video/audio, app registry in Settings | not built |

## Spec mapping (implemented items)

| Spec | Implementation |
|---|---|
| §2 full-stack; declared server actions only; frontend never touches host fs | `app/server/server.mjs` routes; `app/web/js/api.js` is the only client I/O |
| §3 decisions | recorded in instance `config.json` (see instance notes) |
| §5.1 virtual workspace + quota, path normalisation, no symlinks | `store.mjs` `parseVPath` / `absPath` / `validateName` |
| §5.3 upload policy (blocklist, sniffing, chunked, atomic, pre-flight) | `uploads.mjs` (`blockedNameReason`, `sniffReason`, begin→chunk→complete, quota reservation) |
| §6.1 desktop shell, icons, launcher, dock, WM, status summary | `main.js`, `wm.js`, `css/app.css`, `main.js pollStatus` |
| §6.2 mobile < 720 px full-screen sheets, no h-scroll | `css/app.css @media (max-width:719px)` + `wm.js isMobile()` |
| §6.3 Files (Phase-1 subset) + collision Keep both / Replace / Cancel | `files.js`, `store.mjs` `resolveCollision` |
| §6.5 Preview image/PDF/text | `preview.js` (text find/wrap, image zoom, `<embed>` PDF) |
| §6.4 Terminal (English-only, allowlist, Linux-faithful output, sessions, completion) | `terminal.mjs` (tokeniser + handlers, output/read caps, GNU-style errors), `terminal.js` (prompt, history, Tab complete, chips, mobile key row, focus rules) |
| §6.5 Editor (Monaco local bundle, tabs, Vim mode + ex commands, conflict save, drafts, load-order race, error surface) | `editor.js`, `scripts/build-editor.mjs` → `app/web/vendor/editor/` |
| §6.7 Editor/Terminal settings keys | `settings.mjs` (`editorVimMode`, `editorWordWrap`, `editorMinimap`, `editorTabSize`, `terminalFontSize`, `terminalChips`) + `settings.js` rows |
| §9.1 bundle locally, no CDN, no importScripts bootstrap | esbuild bundle + build guard + harness greps |
| §2 text save action with version check | `store.writeTextEntry`, `POST /api/fs/write` (409 conflict carries `currentVersion`) |
| §5.3/§6.3 file-type routing | `files.js` (`isEditableName` → Editor, else Preview); terminal `open`/`edit` actions |
| §6.6 System (cards, charts, meters, breakdown, honest labels, poll only while visible+focused) | `system.js` (60-sample ring buffers, inline SVG sparkline, `/api/storage`), `GET /api/storage`, `GET /api/status` (+ trash) |
| §6.7 Settings (Storage + audit viewer + About) | `settings.js` `fillStorage` / `fillAudit`, `/api/audit` |
| §6.1 custom wallpaper | `wallpapers.mjs`, `POST/GET/DELETE /api/wallpaper*`, `settings.wallpaper = custom:<id>` with migration on delete/load |
| §6.3 Recent location | `GET /api/recent`, Files recent view (read-only, 100 newest, own search/sort) |
| §6.1 layout restore (decision: on) | `layout.windows` (validated, max 16), `wm.getRect()`, per-app `getRestoreState()`, `restoreWindows()` on boot (desktop only) |
| §6.2 mobile refinement + §7 a11y | dialog focus trap + focus return, long-press context menus (files items, desktop icons), bottom-sheet dialogs < 720 px, status-summary wrap |
| §6.7 Settings subset (theme, accent, wallpaper, font scale, animations, dock position) | `settings.js` + `settings.mjs` validation |
| §8.1 owner-only (locked screen, action-layer check) | `auth.mjs`, owner gate in `server.mjs` |
| §8.3/8.4 path safety + write confinement (v:/ only; no host mount) | `store.mjs`; `hostReadOnlyMount: auto` → no host location shown |
| §8.5 upload safety (never script-capable; served `text/plain` / nosniff) | `server.mjs publicMimeFor`, HTML/SVG served as text |
| §8.6 limits (quota, per-file cap, search cap 200, upload expiry 1h, 8 MiB chunks, rate limit) | `store.mjs MAX_RESULTS`, `uploads.mjs`, `server.mjs` |
| §8.7 audit log (no contents) | `audit.mjs` |
| §8.9 honest scope (About text, no fake host data, no sample files) | workspace starts empty; `settings.js` About |
| §9.1 CSP + local bundling; no CDN, no `importScripts` | CSP header in `server.mjs`; fonts + svg local; harness greps assets |
| §9.5 no background daemon in the page; server acts on request only | server is request-driven; shell polls status 30 s |

## Honest gaps / disclosures (through Phase 2)

- **Host read-only (`host:/`)**: not exposed; `hostReadOnlyMount: auto` resolves to "no host
  location" because this standalone runtime does not expose a host scope. Terminal `ls host:/`
  and `status` report it as unavailable. Nothing is faked.
- **Owner auth**: the Muse Space runtime normally provides the owner session. This standalone
  build implements it with a passphrase hash in `auth.json` (scrypt, salt) and an HttpOnly cookie;
  the plaintext is written once to `owner-passphrase.txt` (0600) on the host only.
- **Trash UI**, download, ZIP export, Markdown/video/ZIP preview, and the Settings → About app
  registry UI: deferred to Phase 4 per BUILD §4 (Trash internals + registry objects exist).
- **`rm`/`rmdir` in the terminal** move items into the workspace `.muse-trash/` folder (hidden
  from listings, meta.json per item) as groundwork shared with Phase 4; the Trash UI/restore is
  not built yet, and trashed bytes are not yet counted in quota (terminal `quota` says so).
- **Folder drag-and-drop** is not supported; the Files drop zone says so instead of failing silently.
- **Settings** are persisted server-side and validated; invalid values are rejected and the
  previous value kept.
- **Editor workers (disclosed in Settings → About)**: the app is served as multiple local files,
  so real local workers ship with the bundle — `editor.worker.js` (word-based suggestions),
  plus `ts.worker.js`, `json.worker.js`, `css.worker.js`, `html.worker.js` for Monaco's language
  services (TypeScript/JavaScript, JSON, CSS/LESS/SCSS, HTML/Handlebars/Razor). Workers are
  same-origin module files created by URL; **no CDN, no blob worker, no importScripts bootstrap**.
  Lazy-loaded: nothing loads until the first Editor open or the first file of a given language.
- **Editor bundle size**: 4.8 MB `muse-editor.js` + 176 KB CSS + workers (ts.worker 6.9 MB is the
  largest, fetched only when a JS/TS file opens). First Editor open loads it over the LAN.
- **One tab per file**: opening the same path again focuses its existing tab instead of
  creating a duplicate, so "edit one file in two tabs" cannot happen. Conflicts are detected
  against the server version instead (verified by writing the file via the API while the editor
  held an older version → conflict dialog Reload / Save as copy / Overwrite / Cancel).
- **Text editing cap**: 2 MiB (`maxTextEditMiB`). Larger text files open read-only in Preview
  with the reason stated (the server also refuses writes over the cap with 413).
- **Vim mode**: Normal/Insert/Visual motions, `dd`, `yy`, `p`, `u`, `Ctrl+r`, `/search`,
  `:w`, `:q`, `:wq`, `:qall`; `:!command` and `:shell` are refused with an explanation. No
  plugins, no `.vimrc`.
- **Trash internals without a Trash UI**: the status summary shows a `Trash N` chip only when
  items exist (opens System → Storage); trash bytes are shown separately and are **not** counted
  in quota yet (Phase 4 owns the Trash tab, restore, and quota accounting).
- **System CPU first sample**: `/proc/stat` needs two reads for a CPU percentage; the first
  sample shows "Not available yet" and the chart fills in 2 s later — never a fake number.
- **Layout restore scope**: restores Files windows (path/view/sort), Terminal sessions (by
  session id, cwd and history come from the server), and Editor tabs (saved paths only — an
  unsaved draft is offered via the draft dialog and labelled as a draft). Settings/System/
  Preview windows are not restored, and restore is skipped below 720 px (phones open apps
  full-screen). Geometry is clamped to the viewport on restore.
- **Custom wallpaper**: PNG/JPEG/WebP/GIF only (magic-byte sniffed), ≤ 8 MiB, stored under
  `DATA_DIR/wallpapers/`, served from `/api/wallpaper/file/<id>` with `image/*` + nosniff
  (owner-gated). Deleting the active custom wallpaper falls back to the `cream` preset; a
  missing custom wallpaper in saved settings migrates to `cream` on load.
- **Desktop-only pointer gestures**: window drag/resize are pointer-based; touch long-press
  opens context menus, dialogs become bottom sheets on phones.

## Verification split (BUILD §9.4)

- **Harness-verified** (`node tests/acceptance.mjs`, 160/160): everything from Phase 1 (owner
  gate, files, sort/search, collisions, path safety, uploads/blocklist/sniffing/quota, settings,
  layout, audit, CSP/static bundling) and Phase 2 (write conflicts, terminal grammar + commands,
  sessions/completion, vendor guard, settings validation), plus Phase 3: storage breakdown
  (categories set, sums reconcile with `/api/status` quota usage, largest sorted/excludes trash),
  trash figures in `/api/status`, recent list (newest-first, excludes trash, includes a fresh
  write), custom wallpapers (PNG magic accepted, served `image/png` + nosniff, settings accept
  `custom:<id>`, bootstrap lists it, unknown id rejected 400, non-image refused 415, delete
  falls back to `cream` and the file 404s), layout `windows` (sanitised state, non-restorable
  app 400, >16 400, unsafe values dropped, clearable), settings regression.
- **Browser-verified** (headless Chromium, desktop + 390×844 mobile, light + dark):
  - Phase 1 + 2 checks all re-passed (see earlier sections).
  - Status summary: three meters fill with real numbers (storage % / CPU / RAM) and quick
    buttons open Files/System; trash chip hidden when empty.
  - System app: CPU %, memory used/total, uptime duration, per-core bars (6 cores), 2 sparklines,
    quota + runtime-filesystem rows with basis labels, breakdown bar + 8 legend rows, trash row,
    captured-time labels; polls only while the window is focused/visible.
  - Settings: Storage panel shows the same quota/breakdown numbers as System (single source
    `/api/storage`), audit viewer loads rows (30 shown) with limit selector, custom wallpaper
    upload via the real file input applied `custom:<id>` as desktop background, deleting it fell
    back to the `cream` preset and removed the thumb.
  - Recent: Files → Recent lists the newest files, read-only guard refuses New Folder with a
    toast, breadcrumb/scope text states the read-only scope; Up returns to Workspace.
  - Layout restore: opened Files (inside v:/sub), Terminal (session t1) and Editor (demo.txt),
    waited for the debounced save, reloaded — all three windows came back with the Files path
    v:/sub, the terminal prompt for t1 and the editor tab showing the saved content, at the
    saved geometry (clamped). On a 390 px viewport restore is skipped (0 windows) as designed.
  - Accessibility: dialog traps Tab across its buttons (5 CDP Tabs stayed inside), Escape
    closes and focus returns to the launcher button; dialog result resolves `null` on Escape.
  - Mobile: dialog renders as a bottom sheet (y=715, bottom=844 = viewport height, 16 px top
    radius / 0 bottom), status summary wraps inside 390 px (left 10, right 380), Files
    full-screen without horizontal scroll; desktop restores normally again after clearing metrics.
  - Zero console errors / uncaught rejections in every step.
- **Owner-retest pending**: real phone touch (long-press menus, sheets, keyboard), typing feel
  and Thai IME in Monaco, contrast comfort in both themes, System readability at small widths,
  Vim motions beyond the tested set, multi-hour sessions.
