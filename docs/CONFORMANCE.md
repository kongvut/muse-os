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
  about.mjs    /api/about payload (version, runtime, limits, licences, disclosures, changelog)
  status.mjs   /proc + statfs readers (CPU/mem/uptime/storage)
  terminal.mjs tokenised allowlisted command interpreter (English-only; never a shell),
               sessions (cwd + capped history) persisted in terminal.json
  wallpapers.mjs  custom wallpaper store (content-sniffed PNG/JPEG/WebP/GIF ≤ 8 MiB)
  zip.mjs         streaming ZIP export (stored method, CRC32, exact Content-Length) +
                  central-directory listing reader for Preview (metadata only)
  server.mjs   routes, owner gate, rate limit, CSP, static frontend
app/web/      frontend (vanilla ES modules; nothing external)
  index.html · css/app.css · js/{api,icons,wm,ui,files,preview,settings,terminal,editor,system,main}.js
  assets/fonts (Geist, Geist Mono woff2) · assets/wallpapers (5 svg presets)
  vendor/editor/  built Monaco 0.58 + monaco-vim bundle (muse-editor.js/css, 5 workers,
                  codicon font) — rebuilt with `npm run build:editor`
scripts/editor-entry.js · scripts/build-editor.mjs   vendor bundle entry + esbuild build
tests/acceptance.mjs   223-check harness: launch temp instance, exercise actions + security
docs/CHANGELOG.md      owner-facing v1.0.0 summary (single source for /api/about changelog)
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
| **Phase 4** | Trash UI end-to-end (delete → undo, Trash view, restore w/ collisions, permanent delete + Empty Trash behind confirm, bytes counted in quota + breakdown segment), single-file download (Files/Trash/Preview), ZIP export (progress/cancel, limits) + metadata-only ZIP listing, sanitised Markdown preview, video/audio player with honest codec messaging, app registry in Settings → About | **built** |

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
| §6.3 Trash (delete, undo, restore w/ collisions, permanent delete, Empty Trash, quota accounting) | `store.trash*`, `POST /api/trash/{trash,restore,delete,empty}`, `GET /api/trash`, `/api/trash/raw`; Files Trash view + badge + Delete key + undo toast |
| §6.3 download | `rawUrl(vpath,{download:true})` / `/api/trash/raw?download=1`; context menu + Preview header |
| §6.3 ZIP export + §6.5 ZIP listing | `zip.mjs` (`GET /api/zip?paths=…`, limits from config, Trash excluded), `GET /api/zip/list`, ZIP progress bar with cancel in Files, listing view in Preview |
| §6.5 Markdown preview (sanitised, no images) | `preview.js` `mdToHtml` (escapes raw HTML first, link allowlist https/mailto, image placeholders), rendered/source toggle |
| §6.5 video/audio preview | `preview.js` `renderMedia` (custom play/seek/time/mute, codec error message + download), `MEDIA_TYPES` inline mime |
| §6.7 About registry | Settings → About lists every registry entry (id · name · singleton · sizes · fileTypes) from `APPS` |
| §6.7 Settings subset (theme, accent, wallpaper, font scale, animations, dock position) | `settings.js` + `settings.mjs` validation |
| §8.1 owner-only (locked screen, action-layer check) | `auth.mjs`, owner gate in `server.mjs` |
| §8.3/8.4 path safety + write confinement (v:/ only; no host mount) | `store.mjs`; `hostReadOnlyMount: auto` → no host location shown |
| §8.5 upload safety (never script-capable; served `text/plain` / nosniff) | `server.mjs publicMimeFor`, HTML/SVG served as text |
| §8.6 limits (quota, per-file cap, search cap 200, upload expiry 1h, 8 MiB chunks, rate limit) | `store.mjs MAX_RESULTS`, `uploads.mjs`, `server.mjs` |
| §8.7 audit log (no contents) | `audit.mjs` |
| §8.9 honest scope (About text, no fake host data, no sample files) | workspace starts empty; `settings.js` About |
| §9.1 CSP + local bundling; no CDN, no `importScripts` | CSP header in `server.mjs`; fonts + svg local; harness greps assets |
| §9.5 no background daemon in the page; server acts on request only | server is request-driven; shell polls status 30 s |

## Honest gaps / disclosures (through Phase 4)

- **Host read-only (`host:/`)**: not exposed; `hostReadOnlyMount: auto` resolves to "no host
  location" because this standalone runtime does not expose a host scope. Terminal `ls host:/`
  and `status` report it as unavailable. Nothing is faked.
- **Owner auth**: the Muse Space runtime normally provides the owner session. This standalone
  build implements it with a passphrase hash in `auth.json` (scrypt, salt) and an HttpOnly cookie;
  the plaintext is written once to `owner-passphrase.txt` (0600) on the host only.
- **ZIP export is stored (method 0, no compression)** — the archive size equals the total file
  size; the disclosure is repeated in Settings → About. Limits: `zipExportMaxMiB` (256) of
  content and `zipExportMaxEntries` (2000); Trash is never exported. Progress is exact because
  the archive is built with a computed Content-Length; cancel aborts the request.
- **Markdown preview** uses a small in-house renderer (`preview.js`), not a library: headings,
  paragraphs, emphasis, inline code, fenced code, lists, blockquotes, hr, links (https/mailto
  only, `noopener`), images as placeholders — raw HTML is escaped first, so nothing executes.
  Tables and footnotes are shown as plain text.
- **Video/audio** use a native `<video>/<audio>` element with our own control bar; playable
  codecs depend on the browser — when the element errors, the Preview shows the honest
  "codec not supported" message plus a download link (verified by dispatching the error path
  in the headless browser; the tiny fake MP4 never decodes there).
- **ZIP listing** reads the central directory only (never extracts), capped at 1,000 entries
  and refusing archives > 512 MiB or directories > 16 MiB.
- **`rm`/`rmdir` in the terminal** move items into the workspace `.muse-trash/` folder (hidden
  from listings, meta.json per item); the Files → Trash view restores or permanently deletes
  them, and trashed bytes are counted in quota (terminal `quota` states this).
- **Terminal sessions**: up to 8 sessions persist in `terminal.json` (`MAX_SESSIONS`); the
  chip row has `+ session` and `× session` (`POST /api/terminal/close`, history removed).
  Creating a 9th session is refused with 409 instead of silently recycling a live one;
  session ids are monotonic (persisted `seq`) so a closed id is never reused; outputs are not
  replayed on reopen (only history).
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
- **Trash**: items live in `v:/.muse-trash/<id>/` with a `meta.json`; quota usage **includes**
  Trash bytes and the storage breakdown shows Trash as its own segment (category sums equal
  quota usage). Restore creates missing parent folders; collisions follow Keep both / Replace /
  Cancel. Permanent delete and Empty Trash sit behind confirmation dialogs. Trash is excluded
  from workspace ZIP export and from search/listings.
- **System CPU first sample**: `/proc/stat` needs two reads for a CPU percentage; the first
  sample shows "Not available yet" and the chart fills in 2 s later — never a fake number.
- **Layout restore scope**: restores Files windows (path/view/sort), Terminal sessions (by
  session id, cwd and history come from the server), and Editor tabs (saved paths only — an
  unsaved draft is offered via the draft dialog and labelled as a draft). Settings/System/
  Preview windows are not restored, and restore is skipped below 720 px (phones open apps
  full-screen). Geometry is saved on desktop widths only, so phone sheet sizes never overwrite
  the desktop layout; geometry is clamped to the viewport on restore.
- **Custom wallpaper**: PNG/JPEG/WebP/GIF only (magic-byte sniffed), ≤ 8 MiB, stored under
  `DATA_DIR/wallpapers/`, served from `/api/wallpaper/file/<id>` with `image/*` + nosniff
  (owner-gated). Deleting the active custom wallpaper falls back to the `cream` preset; a
  missing custom wallpaper in saved settings migrates to `cream` on load.
- **Desktop-only pointer gestures**: window drag/resize are pointer-based; touch long-press
  opens context menus, dialogs become bottom sheets on phones.

## Polish pass (after the owner's first walkthrough)

Fixes made after real use, each verified in the browser afterwards:

- **Desktop icons**: keyboard Enter/Space now opens the app (activation was pointer-only
  before); a global `[hidden] { display: none !important }` rule stops hidden toolbar
  buttons (e.g. "ล้าง Trash") from showing outside the Trash view; the lock screen reuses the
  last resolved theme from localStorage so it matches the saved theme before sign-in.
- **Files**: empty-state wording per location (Workspace / Recent "ยังไม่มีไฟล์ล่าสุด" /
  Trash "Trash ว่าง — ไม่มีไฟล์ที่ลบไว้"); the Recent item menu is read-only (open / preview /
  download / copy path / details) and rename is blocked in Recent and Trash; the
  status-summary Trash chip opens the Files Trash view (reusing an open Files window and
  navigating it to Trash instead of stacking a new window).
- **Preview**: text and Markdown previews gained an "เปิดในเอดิเตอร์" button; every Preview
  header keeps the download button.
- **Editor**: explicit empty-state hint when no tab is open ("ยังไม่ได้เปิดไฟล์ …"); tab close
  button enlarged to 24 px for touch.
- **Terminal**: window title is per session (`Terminal — t1 · v:/`) and follows `cd`.
- **System / Settings**: largest-file rows and storage panels no longer overflow at 390 px
  (ellipsis + overflow-wrap) — both now measure 390/390 scrollWidth at phone width.

## Second polish pass (owner walkthrough: "บางจุดยังเก็บงานไม่ละเอียด")

Fixes and small own improvements, each re-verified in the browser afterwards:

- **Editor worker CSP fix (P1)**: Monaco 0.58's default worker factory wraps workers in a
  `blob:` URL, which the `script-src 'self'` CSP blocked (console error on every Editor open,
  contradicting the "no blob worker" disclosure). `MonacoEnvironment.getWorker` now returns
  the same-origin module worker directly; `editor.worker.js` and `ts.worker.js` are fetched
  from `/vendor/editor/` with no CSP errors.
- **Mobile layout corruption (P1)**: window geometry was saved while < 720 px, writing
  full-screen phone sheets into `layout.json` and restoring tiny windows on desktop. Layout
  saves are now desktop-only; opening apps on a phone leaves the desktop layout intact, and
  windows opened under 720 px re-layout to their default desktop size when the viewport
  widens past the breakpoint.
- **Terminal quota text + docs (P1)**: `quota` still said Trash "once enabled" (Trash is
  enabled and counted); the CONFORMANCE "rm/rmdir … not built yet" disclosure was stale too.
  Both now describe the current Trash behaviour.
- **Console cleanliness (P1)**: added `/favicon.svg` + `<link rel="icon">` (killed the
  `/favicon.ico` 404 on every load) and `autocomplete="current-password"` on the lock input.
- **Status summary label (P1)**: `area 0.0%` → `พื้นที่ 0.0%` + Thai tooltip.
- **Preview app icon (own idea)**: the desktop/launcher icon no longer only toasts — it opens
  an empty Preview window with a hint and an "เปิดแอปไฟล์" button (mirrors the Editor empty state).
- **Editor window title (own idea)**: title follows the active tab
  (`เอดิเตอร์ — notes.md`, `•` while dirty).
- **Lock screen (own idea)**: a lock button in the status-summary quick actions calls
  `POST /api/logout` and returns to the lock screen (there was no UI to lock the space).
- **Terminal sessions (own idea)**: `× session` chip closes the current session (confirm
  dialog when it has history; English-only like the rest of the Terminal); opening the
  Terminal picks the newest existing session; initial window titles include the cwd; the
  8-session cap now returns 409 instead of silently recycling a session that may be open.
- **Settings keyboard focus**: re-rendering settings (every save) used to drop focus to
  `<body>`; the control keeps focus across the rebuild, and the audit log controls are reused
  instead of rebuilt when changing the limit / refreshing.
- **Mobile titlebar**: the maximize button (a no-op on full-screen phone sheets) is hidden
  below 720 px.
- **Cleanups**: context-menu Escape listener is removed when the menu closes (was leaked per
  open); dead `|| true` condition removed from Files drag-drop.

## Visual design pass (Phase 1 shell)

Standalone visual pass over the desktop shell; no server actions, CSP, owner gate, terminal,
layout schema or app registry ids changed, and no runtime dependencies were added.

- **App icons + favicon**: revised after owner feedback into an illustrated cutout set (no
  tile/frame/mask, no CSS `drop-shadow`): soft rounded objects with gentle gradients and
  warm cream keylines — layered blue/cream folders with a photo (`files`), brown prompt
  window with `>_` (`terminal`), cream page with blue `</>` + orange pencil (`editor`), photo
  card with blue magnifier (`preview`), monitor with chart (`system`), cream gear with blue
  orb + slider tab (`settings`). The same art renders at 56 px on the desktop, 38 px in the
  dock and 46 px in the launcher (inside the existing containers). The favicon is a gradient
  blue "M" + peach dot on transparency, reused on the lock screen where the emblem sits on a
  flat bordered plate (no clay plate, no drop-shadow). `fileIcon()` glyphs (folder / image /
  pdf / text / file) are rounded outline duotones drawn as local SVGs — the PDF glyph no
  longer uses an SVG `<text>` font dependency.
- **Owner-directed style note**: `BUILD.md` §appearance describes soft-clay icons with a
  contour shadow; the owner rejected shadow styling and the first flat line set, and directed
  the illustrated upstream-reference look instead. Upstream docs stay untouched; this entry
  records the deviation (frameless cutout artwork is preserved).
- **Wallpapers**: `cream`, `dusk`, `forest`, `sunrise`, `mono` keep the same filenames and
  preset names (settings validation/migration untouched) with layered gradients, soft
  curve/ring geometry and a gentle vignette. `cream` (default) was redrawn around a large
  shape-drawn Muse-blue "Muse OS" wordmark + swash, an original cream assistant mascot
  ("Mochi", leaf sprout, cheeks, smile) and floating gradient stationery (blue/cream folder
  + photo, polaroid, calendar, envelope, gear) — no third-party mascot art.
- **Shell**: desktop icon hover plate + rounded label chip (88% `--surface` behind `--text`,
  no text-shadow hack), focus ring inside the icon tile so it never clips at the viewport
  edge; icon drop-shadows and the label-chip shadow were removed, leaving flat illustrated
  artwork; dock 48 px targets with hover, grey running dot vs 14×3 accent focused pill,
  accent launcher button; launcher panel 3-column grid (6 apps = 2 tidy rows), 44 px search,
  focus rings; status summary 92% surface pill with hairline dividers, tabular numerals, pill
  meters and 30 px quick buttons; window chrome keeps the 38 px titlebar height (Files body
  height/ratio unchanged), 30 px controls, layered light/dark shadows, 36 px controls on
  phones; toasts, dialogs and menus restyled within the existing palette and radius tokens
  (win 14 / dock 16 / panel 10 / btn 8 / chip 7).
- **Lock screen**: Muse emblem on a flat bordered plate (no drop-shadow), 1.75 rem title,
  filled input (46 px) and accent button (46 px), `--danger` error styling, CSS-only
  blob/ring backdrop in both themes. Form ids/names and `autocomplete="current-password"`
  unchanged.
- **Small fixes/decisions**: light `--muted` darkened `#7C705F → #695E4E` so secondary text
  reaches AA on every surface (token-level; secondary text in all apps gets slightly darker,
  no layout change); `.btn.btn-accent:hover` keeps the accent background (was overridden by
  `.btn:hover`, turning primary buttons brown on hover in dialogs/lock); mobile status
  summary sits 80 px from the bottom (6 px gap above the dock). Shared `.btn/.input/.chip`
  primitives were otherwise left untouched; window chrome changes apply to all app frames.

### Contrast (measured in the running app)

Toggled through Settings → theme (not `data-theme`), sampled computed colors after the 850 ms
transition from the real elements (`canvas`-resolved color-mix), compositing translucent
surfaces over worst-case `#000`/`#fff` wallpaper pixels:

| Pair | Light | Dark |
|---|---|---|
| `--text` / `--surface` (window title, body) | 14.03 | 12.78 |
| `--text` / `--surface-2` (titlebar, launcher hover) | 12.22 | 11.73 |
| `--muted` / `--surface` | 5.93 | 6.59 |
| `--muted` / `--surface-2` | 5.17 | 6.05 |
| `--muted` / `--surface-3` | 4.63 | 5.37 |
| `#fff` / `--accent` #006BFF (primary button) | 4.62 | 4.62 |
| `--danger` / `--surface` (lock error) | 6.12 | 7.60 |
| desktop label text / 88% surface chip (worst case) | 10.62 | 8.73 |
| status-summary muted text / 92% surface (worst case) | 4.98 | 5.20 |

All ≥ 4.5:1 (AA). Desktop labels use the chip backdrop, so legibility no longer depends on
the wallpaper pixel underneath; the ratios above are worst-case composites, not per-wallpaper
samples. Colour tokens/surfaces were not changed in the later icon + `cream` wallpaper
revision, so these measured ratios still apply.

## Visual design pass — Phase 2 (Terminal, Editor, short-viewport icons)

Owner-directed visual polish for the Terminal and Editor plus a shell layout fix; behaviour,
allowlist, keymaps, Vim ex commands, save/conflict logic, settings keys and registry ids are
unchanged.

- **Short-viewport desktop icons**: default (unsaved) placement computes rows per column as
  `clamp(3, floor((innerHeight - 200) / 104), 5)` and overflows into the next column; a
  debounced (150 ms) resize listener re-renders only when the row count changes. Icons with a
  saved position in `layout.json` are re-applied as-is and never moved.
- **Terminal** (still dark cocoa `#1E1813` in both themes): prompt is rendered as segments —
  user `#8EC5FF`, host `#FFB47A`, path `#FFE4BF`, `$` separator `#FF9F5A`, `@`/`:` muted
  `#B8A48E`. Full ANSI 30-37/90-97 palette, error block `#FF9B8A` on a 9% tint + 2 px left
  rule, dim `#B3A28C`, caret `#FF9F5A`, selection `#3F5E86`; 7 px block spacing; native
  `scrollbar-color` + WebKit scrollbar styling; chip row restyled (`+ session` peach,
  `× session` rose), mobile key row touch targets 44×40 px minimum. The terminal input keeps
  `outline: none` (caret shows focus); every chip/key keeps a visible focus ring.
- **Editor**: `muse-light` / `muse-dark` define real token rules (comment, keyword, string,
  number, type, function, tag, attribute, regexp, operator, delimiter, invalid) plus chrome
  colours (selection/inactive selection/highlight, line highlight, find/suggest/hover widgets,
  overview ruler, scrollbars, minimap slider, indent guides, bracket matching and bracket
  pairs, diff colours, input/list states). Tabs strip, status bar, banners, empty state,
  focus rings, close-button hover and dirty dot align with the shell; Vim status bar is a
  monospace mode badge (NORMAL/INSERT/VISUAL/REPLACE colours) driven by a MutationObserver
  on monaco-vim's status element (`data-mode` attribute — monaco-vim ships no mode classes).
  Mobile ≤719 px keeps tabs on one row, 28×28 close targets, 32 px "+" and a compact status bar.
- **Contrast (measured live in the running app; palette calculation for unused pairs)**:
  - Terminal on `#1E1813`: prompt user 9.69, `@`/`:` 7.31, host 10.09, path 14.31, `$` 8.67;
    normal 14.87, dim 7.08, error (composited over its 9% tint) 7.34, chip 13.61, `+ session`
    10.10, `× session` 11.00; selection `#F4EBDD` / `#3F5E86` 5.63; ANSI 30-37/90-97:
    5.32, 8.62, 11.18, 12.41, 9.69, 9.95, 11.97, 14.87, 7.67, 10.24, 12.66, 14.02, 11.15,
    11.80, 13.26, 16.66.
  - Editor tokens — light on `#FBF7EF`: plain 14.03, comment 5.56, keyword 5.98, string 4.72,
    number 4.90, type 5.37, function 6.75, tag 5.47, attribute 5.55, regexp 4.69, operator/
    delimiter 7.91, invalid 5.30. Dark on `#2A231C`: plain 12.78, comment 5.52, keyword 8.22,
    string 9.89, number 10.24, type 10.26, function 8.25, tag 7.60, attribute 10.95, regexp
    8.90, operator 9.47, delimiter 8.02, invalid 7.00.
  - Live probes confirmed representative DOM pairs (light keyword 5.98 / string 4.72 / number
    4.90 / regexp 4.69 / operator 7.91; dark keyword 8.22 / string 9.89 / number 10.24 /
    regexp 8.90 / operator+delimiter 8.02), status-bar muted 5.17 light / 6.05 dark and Vim
    badges white on NORMAL `#006BFF` 4.62, INSERT `#1B7F5C` 4.96, VISUAL `#6B3FA6` 7.27,
    REPLACE `#B3261E` 6.54. Shell palette ratios above are unchanged.
- **Disclosures**: no new dependencies/assets/CDN/URLs; only visual code, CSS, three harness
  source guards and docs changed. The Vim status mode attribute is visual-only; monaco-vim
  document/ex-command behaviour is untouched. Terminal stays dark in both themes by design.

## Visual design pass — Phase 3 (Files, Preview, System, Settings)

Visual-only polish of the four remaining apps; behaviour, routes, endpoints, settings keys,
registry ids, wallpaper presets and layout schema are unchanged. No new dependencies, assets
or URLs (the app/web external-URL gate stays clean; harness remained 198/198 at that pass).

- **Files**: toolbar is grouped into a nav pill (back/up/recent/trash + Trash badge),
  breadcrumbs (long crumbs ellipsize/scroll), an icon search field, a utility group
  (sort/view) and an action group (new folder/new file/upload) with shell hover/active/focus
  states; grid cards use 68 px framed tiles (real images get framed photo thumbs), single-line
  ellipsized labels with title tooltip, accent selection tint/border and a drop target; list
  rows align name / size (right, tabular) / modified (tabular) / type with a sticky header,
  38 px rhythm, hover and accent selection; status/scope bars use surface tokens + tabular
  numerals; uploads panel and ZIP progress bar restyled; empty states are dashed cards;
  mobile toolbar wraps into two rows with 34 px buttons and Files body stays ≥ 75% of the
  844 px viewport (measured 648/844 = 76.8%), with no horizontal overflow.
- **Preview**: header restructured into title + dot-separated meta chips + wrapping tool
  group with a primary accent download button; image stage uses a soft CSS checkerboard with
  a rounded frame and segmented zoom pill (`−`, readout, `+`, fit-icon, `100%`); PDF sits in
  a bordered rounded frame with a caption bar; text is a bordered mono panel with shell find
  input, active-tint wrap toggle (`aria-pressed`) and white-on-accent active match; Markdown
  typography covers h1–h6, paragraphs, lists, nested-list margins, blockquotes, inline/fenced
  code, hr, links via a `--link` token (AA in both themes), `.md-img-ph` placeholder, plus
  defensive table/definition styling; media card wraps player + shell control bar + dashed
  codec-error panel; ZIP list is a mono table with aligned name/size/date, zebra/hover and
  info bar; unsupported types use a tidy card + definition list.
- **System**: card typography/rhythm (uppercase labels, tabular big numbers, sub-label
  hierarchy, source/capture footer), tinted sparkline containers, per-core mini bars, rounded
  meter tracks/fills (70/90 thresholds unchanged), storage rows with mono tabular values,
  breakdown legend as aligned columns (dot, label, file count, mono bytes, right-aligned
  percent), zebra/hover largest-files table; cards stack 1-column below 480 px with no
  horizontal overflow.
- **Settings**: section headings with accent marker and divider spacing; rows stack
  label-over-control on mobile; shell-consistent seg/switch/slider/input/reset styling with
  focus rings and disabled states; swatches + mono hex input; wallpaper picker as a 3-column
  grid (aspect-ratio thumbs, upload tile, delete-badge hover/focus); storage panel shares the
  System legend/bar/largest-files styling; audit viewer has a sticky toolbar, scrollable mono
  list with hover, explicit `ok`/`rejected` text labels plus a left danger rule for rejected
  rows (not colour alone); registry cards in a responsive 2-column grid with code tags; About
  block card; native select options use theme colours.
- **Contrast (measured live in the running app, colours composited over actual backgrounds;
  light / dark)**: `--text` on surface 14.03 / 12.78, on surface-2 12.22 / 11.73; `--muted`
  on surface 5.93 / 6.59, on surface-2 5.17 / 6.05; Files selected row text 11.58 / 11.43 and
  muted columns 4.90 / 5.89; Files status muted 5.17 / 6.05, scope 5.93 / 6.59; Markdown body
  14.03 / 12.78, links 6.37 / 4.87, inline code 11.87 / 11.03, blockquote 5.64 / 5.65; text
  panel 14.03 / 12.78; find placeholder 5.17 / 6.05; preview download (white on accent) 4.62
  / 4.62; settings hints 5.93 / 6.59; storage note/audit note/about 5.17 / 6.05; audit
  rejected result 5.33 / 6.98; registry code 5.93 / 6.59; system card labels 5.17 / 6.05,
  big numbers 12.22 / 11.73, breakdown values/percentages 5.17 / 6.05. The `--link` token
  mixes 70% accent with theme text (raw `--accent` as body text would be 4.32 / 3.35).
- **Disclosures**: visual-only; the Markdown renderer was not extended — the table/nested-list
  CSS is defensive styling, not a renderer feature. Grid thumbs/glyph tiles, image checkerboard
  and all styling are CSS-only; `fileIcon()` is unchanged from the icon rework.
- **Review pass**: two state-style regressions found on re-check were fixed — primary accent
  buttons keep their accent fill while pressed (keyboard/touch `:active` had fallen through
  to the shared `.btn:active` surface fill: white on surface-3 1.38:1 in light; now white on
  accent 4.62:1 in both themes), and the custom-wallpaper delete badge uses the dark `--bg`
  glyph on `--danger` in dark theme (white on `--danger` was 2.04:1; now 8.55:1, light stays
  white on danger 6.54:1). The media seek slider now matches the base range selector's
  specificity so the 4 px track applies, and the ZIP progress track/fill share the uploads
  pill radius.

## Settings redesign — sidebar + detail panes, System merged (ticket 04)

- **Shell**: the Settings window (app id `settings`, singleton) defaults to 940×640 with
  min 560×380, a 212 px sidebar and a detail pane that scrolls on its own. Sidebar groups:
  ทั่วไป (รูปลักษณะ · เอดิเตอร์ · เทอร์มินัล) and ระบบ (ระบบ · บันทึกกิจกรรม · แอปในระบบ ·
  เกี่ยวกับ); each item is a real button with a small stroke icon and Thai label. Selection is
  the accent tint + border with `aria-current="page"`, and the active pane title is repeated in
  the detail header. Last pane is remembered in `localStorage` (`muse-settings-pane`, not
  `layout.json`) and validated against the pane list. An optional sidebar search filters pane
  titles (hidden on mobile so the tab strip stays one row).
- **Storage choice**: the separate พื้นที่เก็บข้อมูล pane was folded into ระบบ — every datum
  from the old Storage panel is in the storage card + breakdown (quota line + meter, quota
  basis, runtime filesystem, Trash, breakdown bar + legend with counts/bytes/%, largest files,
  source note). Largest files now render the `/api/storage` top list (up to 10, server-capped)
  instead of System's old 5.
- **Keyboard & a11y**: sidebar buttons use roving tabindex (one tab stop; focus moves with the
  arrows), ArrowUp/ArrowDown (and Left/Right) move focus, Home/End jump to first/last visible
  item, Enter/Space activate (native button click), and focusing an item keeps the roving stop
  in sync. Switching panes moves focus to the detail `section` (`tabindex="-1"`,
  `preventScroll`, outline suppressed) so screen-reader users land in the new pane; sidebar
  focus-visible is a 2 px accent ring. Pane re-renders keep keyboard focus across the rebuild
  via the pane-body focus path (switch, seg, range, hex input and audit select verified).
- **System merged**: `system.js` is repurposed as the ระบบ pane controller; the `system` app is
  removed from `APPS` (registry now files, terminal, editor, preview, settings — no desktop
  icon, dock entry or launcher tile; registry/About list 5 apps). The status-summary quick
  action (`#ss-open-system`, aria-label `เปิดการตั้งค่า — ระบบ`) opens Settings on the ระบบ
  pane (fresh window starts there; an already-open Settings retargets the pane and focuses it).
  CPU/memory/uptime/storage cards keep their honest labels, sources, capture times and 70/90
  thresholds; the breakdown shows all largest-file rows plus a note that numbers come from
  `/api/storage` and workspace quota, runtime disk and host disk are different figures.
  Polling: `/api/status` ~2 s (with `/api/storage` on open/refresh/every 15 ticks) runs ONLY
  while the ระบบ pane is active, the Settings window is focused and not minimized, and
  `document.visibilityState === 'visible'`; the interval is cleared otherwise, resume calls
  `tick(true)` immediately, samples/status/storage are cached across pane switches, and closing
  Settings clears the interval and the `wm:change` / `visibilitychange` listeners. Sparklines
  show a calm dashed-baseline placeholder with caption `รอข้อมูล ~2 วิ` until 2 real samples
  exist, then draw the line (no invented points).
- **Layout compatibility**: `system` is a retired/legacy id in `app/server/layout.mjs` —
  `loadLayout()` drops it from `iconPositions`, `pinnedApps` and `windows` (so `/api/layout`
  and bootstrap never expose it), and `validateLayoutPatch` ignores/drops it in incoming
  patches and in the copied current state, so old layout.json files and stale clients never
  throw; genuinely unknown ids are still rejected 400 (`unknown app`, `app is not restorable`)
  and the window cap still rejects 400.
- **Contrast (measured live, light / dark)**: sidebar label on surface-2 12.22 / 11.73, group
  title 5.17 / 6.05, active label 11.42 / 11.32, active icon 5.18 / 4.31 (non-text), pane title
  14.03 / 12.78, row label 14.03 / 12.78, row hint 5.93 / 6.59, search input 14.03 / 12.78;
  dark: system note 6.05, source line 6.59, storage values 6.05, breakdown values 6.05, audit
  hint 6.59, audit time/result 6.05, registry meta 6.05, registry note 6.59, About 6.05
  (light counterparts use the Phase 3 tokens: 5.93 / 5.17).
- **Disclosures**: no ความปลอดภัย (PIN) pane yet — out of scope for this ticket; the sidebar
  lists only panes with existing content, and the existing About block moved verbatim into the
  เกี่ยวกับ pane (new About content is a later ticket). Terminal was not touched, so its help
  text still reads "Aligned system report (same numbers as System)". `icons.js` keeps the
  unused `appArt('system')` arm. Mobile hides the optional sidebar search to keep the tab strip
  to one row. Legacy layout `system` entries are dropped on load / next save, not migrated.

## About / version page (ticket 05)

- **Server**: `GET /api/about` is owner-gated by the existing gate (401 without the owner
  cookie) and returns a small, deterministic payload with exactly: `osName`, `version`
  (instance config), `guideVersion` (`1.0.0`), `runtime: { node, platform, arch }`,
  `startedAt`, `uptimeSec`, `limits: { maxUploadFileMiB, maxTextEditMiB, zipExportMaxMiB,
  zipExportMaxEntries }` (from the instance config, including the two ZIP caps bootstrap does
  not expose), `quotaBasis`, `licences: [{ name, licence }]`, `disclosures: [...]` and
  `changelog: [{ version, items }]`. `startedAt`/`uptimeSec` are the Muse OS **server process**
  start and uptime (derived from `process.uptime()`), labelled as such and distinct from the
  System pane's `/proc/uptime` host uptime. No secrets, instance paths or environment values
  are included; the payload is plain text with no URLs. The changelog is parsed from
  `docs/CHANGELOG.md` once per process (cached); if the file is missing the payload carries
  `[]` and the pane shows an explicit `ไม่มีข้อมูล changelog ในรันไทม์นี้` line instead of an
  empty section.
- **Sources**: licences are `Muse OS — MIT` (root `LICENSE`), `Monaco Editor — MIT`,
  `monaco-vim — MIT` (verified from registry metadata with `npm view monaco-editor@0.58.0
  license` and `npm view monaco-vim@0.4.4 license`; no licence text ships inside the vendor
  bundle), and `Geist & Geist Mono (fonts) — see upstream font licence` because no bundled
  font licence text exists in `app/web/assets/fonts` (a string probe of the woff2 files found
  none) — the honest fallback the brief allows. `disclosures` holds 8 plain-text items: not a
  real OS/SSH/shell and Terminal is an allowlisted English command set; host:/ unavailable
  (quota/runtime/host disk are distinct figures); ZIP stored (method 0, no compression);
  Editor one tab per file and drafts never restored as saved files (matches `editor.js`:
  drafts restore only through a prompt, set `dirty`, and layout restore uses saved paths
  only); Markdown preview is a subset renderer (headings, emphasis/strikethrough, inline and
  fenced code, flat lists, blockquotes, links, rules) where raw HTML is escaped, tables are
  not rendered and images show placeholders never loaded (verified against `mdToHtml`); editor
  workers are same-origin ESM module workers with no CDN/importScripts bootstrap (verified in
  `scripts/build-editor.mjs`); layout restore covers saved Files/Terminal/Editor windows with
  desktop-only geometry; Trash counts toward quota (rm/rmdir → Trash).
- **Changelog**: `docs/CHANGELOG.md` is the single source — an owner-facing plain-text summary
  of the v1.0.0 build (four phases, hardening incl. CSP-safe editor workers and desktop-only
  layout saves, visual passes, Settings redesign, About page, disclosed limits) with no dates
  and no URLs; `/api/about` parses its `##` section bullets once per process and strips inline
  markdown backticks so the API text stays plain (the file itself must stay plain text +
  backticks — no links).
- **Pane UI** (เกี่ยวกับ): hero with the favicon emblem, `Muse OS` name, `v<version>` badge,
  Thai tagline and the `คัดลอกข้อมูลเวอร์ชัน` button; sections เวอร์ชัน (OS version · build
  guide/spec 1.0.0), รันไทม์ (Node · platform/arch · server start · server uptime, labelled
  as the Muse OS server process rather than host uptime), ข้อจำกัด (upload/text-edit/ZIP
  limits + quota basis), มีอะไรใหม่ (changelog version chip + bullets), เครดิต &
  สัญญาอนุญาต and ข้อจำกัดที่เปิดเผย (disclosures). Loading/error states are shown, and a
  resolved response is discarded if the pane was already switched away (`about.isConnected`).
  The copy button builds a plain-text summary (name/version, guide, runtime, limits, quota
  basis, licences), uses `navigator.clipboard.writeText` and falls back to a temporary
  textarea + `document.execCommand('copy')`; success/failure is toasted (`คัดลอกข้อมูลเวอร์ชันแล้ว`).
  The app-registry cards stay in their own แอปในระบบ pane.
- **Lock screen**: a footer line `Muse OS — v1.0.0` sits at the bottom of the lock card
  (visible before login). It is the static build/guide version: `main.js` holds
  `BUILD_VERSION = '1.0.0'` and `applyLockFooter()` (called from `boot()` and `showLock()`)
  sets the footer; the HTML carries the same text as a no-JS fallback. No instance config is
  fetched pre-auth and `/api/session` is unchanged (owner gate untouched); the instance config
  version is shown in Settings → เกี่ยวกับ. A harness invariant asserts `BUILD_VERSION` equals
  `/api/about.guideVersion`.
- **Contrast (measured live, light / dark)**: hero tagline on the tinted hero 4.78 / 5.81,
  section headings 12.22 / 11.73, key labels and licence values 5.17 / 6.05, list text
  12.22 / 11.73, copy button 12.22 / 11.73, version badge 5.93 / 6.59, licence note
  5.17 / 6.05; lock footer uses `--muted` on surface (5.93 / 6.59 tokens).
- **Disclosures**: no bundled font licence file exists in the repo (Geist credit says "see
  upstream font licence"); Monaco/monaco-vim are credited MIT from registry metadata (no
  in-repo licence texts ship with the vendor files); the lock footer shows the static build
  version rather than live config; clipboard copy over a non-loopback plain HTTP origin relies
  on the textarea fallback (loopback is a secure context); the old verbose About lines were
  replaced by the live sections above — assistant/owner display names are no longer on the
  About page (the app list remains in แอปในระบบ; the `workspaceQuotaBytes` figure remains in
  the ระบบ storage card, while About carries the quota basis string), and every old
  disclosure fact is carried into `disclosures`/`limits`/`changelog`.

## Terminal host + fastfetch (ticket 06)

- **`terminalHost` setting**: new validated settings key (default `''` = inherit). Allowed
  values: empty string or `^[a-z0-9][a-z0-9-]{0,31}$` (lowercase letters, digits, hyphens;
  1–32 chars, starting alphanumeric); invalid values are rejected by `validatePatch` with a
  clear 400 message and the previous value kept. Resolution rule (single helper
  `terminalHostName()` in `settings.mjs`): `terminalHost` when set, otherwise the assistant
  name lowercased/whitespace-stripped exactly as before. Applied to the terminal prompt
  (`user@host:cwd$`), the `hostname` command, the `status` command's host line and every
  session prompt from `/api/terminal/*` (list/create/run); `whoami` stays `terminalUsername`
  and the assistant name in config / Settings → เกี่ยวกับ is untouched. This is a display
  name only — `host:/` remains unavailable and no host directory is exposed.
- **Settings → เทอร์มินัล**: new text field ชื่อโฮสต์ในเทอร์มินัล with hint
  `a-z 0-9 - (1–32 ตัว) · เว้นว่าง = ใช้ชื่อ assistant` and placeholder = current fallback
  (assistant name lowercased); saved through the normal settings round-trip; client-side
  validation shows a Thai error toast and reverts the field, while the server validation
  remains authoritative. Open terminal windows pick up the new prompt on the next command
  (the server returns the prompt on every run) — no reload; the client-side prompt fallback
  also honours `terminalHost`.
- **`fastfetch`**: allowlisted read-only command (visible in `help`, `help fastfetch` usage,
  completion suggests it; no shell/exec/child_process). Output: an original block-character
  Muse "M" with a peach dot coloured via the terminal ANSI palette (bold + 94 light blue + 34
  blue + 33 peach; only single-code escapes the frontend parses) on the left, with a compact
  aligned info list on the right: OS (Muse OS v<version>, build guide/spec 1.0.0), Host
  (resolved terminal host), User / Session (terminalUsername · session id · cwd), Uptime
  (duration only, `/proc/uptime`), CPU (cores + load average + utilisation % when a real
  sample exists, else `utilisation sampling…`), Memory (used / total + swap), Workspace
  (used / quota + basis), Runtime FS (total / available, runtime disk not the whole host — no
  host path printed; or `not measured in this runtime`), Runtime (Node version,
  platform/arch, kernel `os.release()` labelled). Data comes from the same `status()` reader
  as the `status` command (no duplicated math; note `status()` advances the CPU sample).
  Output stays under the existing 64 KB cap. The client sends an optional `cols` hint
  (measured from live font metrics minus one column, clamped 20–200 server-side; default 80
  when absent): wide terminals (>=64 cols) render the 18-column emblem side-by-side with
  wrapped info (hanging indent); narrow terminals stack a shrunk 12-column emblem above
  wrapped info, with hyphen/slash-aware word wrapping so 390 px mobile output fits its width
  without interleaving emblem and text.
- **Disclosures**: `terminalHost` only changes the displayed host in the terminal — it is not
  the machine's real hostname (`os.hostname()` is never used) and it does not rename the
  assistant; `host:/` is still unavailable; `fastfetch` prints no host paths (`DATA_DIR`),
  no secrets and no environment variables, while the earlier `status` / `df` / `quota`
  commands keep their existing path printing untouched; kernel release comes from Node
  `os.release()` and is labelled, whereas `/api/about` runtime intentionally exposes only
  node/platform/arch.

## Verification split (BUILD §9.4)

- **Harness-verified** (`node tests/acceptance.mjs`, **223/223**): everything from Phases 1–3
  (owner gate, files, sort/search, collisions, path safety, uploads/blocklist/sniffing/quota,
  settings, layout, audit, CSP/static bundling, write conflicts, terminal grammar + commands,
  sessions/completion, vendor guard, storage breakdown/recent/wallpapers/layout windows), plus
  Phase 4: Trash lifecycle (move → quota still counts → list metadata → raw download-safe →
  restore → collision 409 / cancel / keep-both / replace with version bump → permanent delete →
  Empty Trash → missing-path ok:false → bad id 400), breakdown includes trash and reconciles,
  video/mp4 served inline with nosniff, ZIP export (application/zip, PK header, exact
  Content-Length, round-trip upload, listing names/sizes/method), ZIP listing on non-zip → 400,
  whole-workspace export excludes Trash, zip of `v:/.muse-trash` refused 400, terminal session
  cap 409 + close frees a slot, terminal quota names Trash, favicon served, 5 preset
  wallpapers served as local SVG (no external refs, failing filenames reported), app/web
  source URL gate clean (vendor excluded, exact SVG/XLink xmlns allowlist; proven to fire on
  a scratch CDN href while namespace-only markup stays clean), editor frontend source guard
  for a same-origin Monaco Worker (execution is browser-verified below), Phase 2 source
  guards for the segmented terminal prompt + full ANSI palette, editor token/chrome rules
  for both palettes, and the auto-fit icon rows + debounced resize, plus the Settings redesign
  guards: a legacy layout.json containing `system` in iconPositions/pinnedApps/windows is
  ignored on load (no `system`, pinnedApps `files,settings`, no windows), layout patches
  tolerate and drop legacy `system` icon/pin/window entries, unknown pinned/window app ids
  still return 400 (alongside the existing unknown icon-position 400), and the `/api/settings`
  key set has the expected keys (now 13 — `terminalHost` added in ticket 06), plus the
  terminal-enhancement guards: `terminalHost` valid value saved, invalid values (uppercase,
  leading hyphen, 33 chars, space, underscore, number) rejected 400 with the previous kept,
  empty string clears; `hostname`/prompt/sessions/`status` reflect the override and fall back
  to the assistant name; `fastfetch` allowlisted with Muse OS/version/host/uptime/CPU/memory/
  workspace/runtime lines, ANSI blue/peach/bold without compound escapes, 80-col fit, 44-col
  stacked narrow layout, clamped `cols` for absurd values, listed in `help`, suggested by
  completion and `help fastfetch` usage works; plus the About-page guards: anonymous
  `/api/about` denied 401; owner `/api/about` returns the exact key set with honest values
  (osName/version/guideVersion, runtime matching the running Node process, limits from
  config, quotaBasis, MIT licences + Geist "see upstream font licence", 8+ disclosures,
  changelog `v1.0.0` with at least 8 items including a Phase 4 line); the payload contains no
  passphrase, auth hash/salt or session token (all four real values asserted non-empty first)
  and no `http(s)://` strings (the URL regex is proven on known-positive strings in the same
  check); and the frontend `BUILD_VERSION` constant equals `/api/about.guideVersion` (lock
  footer invariant).
- **Browser-verified** (headless Chromium, desktop, dark theme; all earlier steps re-passed):
  - Files: Delete key trashes selection → toast with **เลิกทำ** button restores it; Trash badge
    appears after refresh (1 · "1 รายการ · 24 B"); Trash view lists items with scope text and
    shows the Empty Trash button only there; double-click restores; item context menu offers
    กู้คืน / ดาวน์โหลด / ลบถาวร (ยืนยัน) → confirmation dialog → permanent delete; Empty Trash
    confirm dialog clears it and hides the badge.
  - Item menu in Workspace now includes ดาวน์โหลด / ส่งออก ZIP / ย้ายเข้า Trash; "ส่งออก ZIP"
    on a folder showed the progress overlay and finished with the toast `ส่งออก ZIP แล้ว:
    docs.zip (124 B)`.
  - Preview: Markdown renders h1/strong/code/list, `<script>` appears as text with zero script
    elements, image becomes a placeholder with zero `<img>`, `javascript:` link dropped while
    https link has `rel="noopener noreferrer"`, source toggle works; ZIP preview lists entries
    (name · size · date); video preview shows the codec error panel + download link when the
    element errors; every Preview header has a download button.
  - Settings → About: 6 registry cards with manifest metadata (singleton/sizes/fileTypes) and
    the Phase 4 disclosure lines (superseded: after System merged into Settings the registry
    shows 5 apps — see the Settings redesign section).
  - Zero console errors / uncaught rejections throughout.
- **Polish pass verified in the browser** (see the section above): keyboard icon activation,
  hidden-button rule, per-location empty states, read-only Recent menu, Trash chip navigation,
  Preview open-in-editor, Editor empty hint, Terminal titles, 390 px overflow fixes — all with
  zero console errors.
- **Second polish pass verified in the browser** (headless Chromium, light + dark, 1280 px and
  390 px): Editor opens `app.js` with `editor.worker.js` + `ts.worker.js` fetched same-origin
  and zero CSP errors; title `เอดิเตอร์ — app.js` gains `•` while dirty and clears on save;
  Preview icon opens the empty window and its button opens Files; Settings switch keeps focus
  across the re-render (Space toggles twice), a control below the storage panel (Vim mode)
  keeps focus too, and the audit select keeps focus on change; Terminal `quota` shows the
  Trash line, `+ session` opens t2, `× session` closes it and removes it server-side (the next
  session gets a fresh id), initial title includes the cwd; lock button → lock screen → login
  works with no 401 poll race; at 390 px the max button is hidden, the Preview empty state has
  no overflow, the Terminal chip row scrolls horizontally, and opening Files leaves the saved
  desktop layout (700×500 at 30,40) untouched, which restores exactly on desktop; widening the
  viewport without reload snaps a phone-opened Files window to 880×580 at 24,24; status summary
  reads `พื้นที่ 0.0%`; zero console errors/warnings (dark + light; only a Chromium verbose note
  about the lock form's missing username field remains).
- **Visual design pass verified in the browser** (headless Chromium, 1280×800 + 390×844,
  light + dark toggled through Settings): reviewed screenshots of desktop (light/dark), Files
  grid (light/dark), dock, launcher (light/dark), lock screen (light/dark) and mobile
  desktop/launcher/lock; icons read at 56 px desktop, 38 px dock and 46 px launcher on both
  wallpapers; dock
  shows a grey running dot for unfocused Files vs an accent focused pill for Settings with
  two windows open; Tab reaches the first desktop icon with a 2 px solid accent outline and
  the terminal input still has no outline/box-shadow; reduced-motion emulation yields 0 s
  transitions; 390 px: document scrollWidth 390/390, per-element overflow sweep clean
  (intentional scrollers excluded), status summary gap 6 px above the dock, launcher tiles
  103×104, phone window buttons 36×36, lock input/button 46 px; Files list body measures
  432/580 px (74.5%) of its window — an A/B probe with the titlebar hairline removed gave the
  same 432 px (the 1 px border sits inside the 38 px border-box, not in the body); zero
  console errors/warnings. Extra checks after review: `dusk` + `forest` also captured in both
  themes via the Settings preset buttons (label chips, status-summary pill and dock stay
  legible on the dark wallpapers); System and the Preview empty state inspected in light
  after the `--muted` change; Files list view (7 rows incl. header, 6 icons) renders the
  redrawn glyphs aligned; the six redesigned icons are shown together in the launcher at
  46 px and on the desktop at 56 px, with folder + gear in the dock at 38 px; launcher search
  `ไฟล์` leaves one visible tile in the 3-column grid; Tab focus on an icon moved to x = 0
  shows the solid 2 px accent ring fully inside the tile (`outline-offset: -2px`).
- **Icon + wallpaper rework verified in the browser** (headless Chromium after owner
  feedback, 1280×800 + 390×844): screenshots reviewed for desktop `cream` light and dark,
  desktop `dusk` light, Files grid light (folder/pdf/txt/csv/bin glyphs), launcher dark
  (all six 46 px), lock screen dark (gradient M emblem, flat plate), mobile 390 px light;
  computed `filter: none` on `.di-art` in desktop/dock/launcher and no label-chip shadow;
  rendered SVG boxes 56 px desktop / 38 px dock / 46 px launcher; mobile document
  scrollWidth 390/390 with per-element overflow sweep clean, status-summary gap 6 px above
  the dock; zero console errors/warnings on a clean load; `node tests/acceptance.mjs`
  passed after the edits (including the 5-wallpaper local-SVG and app/web URL gates).
- **Phase 2 visual pass verified in the browser** (headless Chromium, desktop 1280×800 +
  800×600 and mobile 390×844, light + dark toggled through Settings):
  - Icons: 800×600 → 2 columns × 3 rows (all bottoms ≤ 375 px); 1280×800 → 5 rows + 1
    (bottom 583 px); with saved `system` at (400,120), 800×600 ↔ 1280×800 resizes kept the
    saved position while unsaved icons refit (reload confirmed the layout state).
  - Terminal: light and dark screenshots after `help`, `ls -l` (blue folder) and rejected
    `ls | cat` (tinted error block); prompt segment computed colours 8EC5FF / FFB47A /
    FFE4BF / FF9F5A; input outline none + caret FF9F5A; chip focus ring solid 2 px 8EC5FF;
    mobile 390: key row 4 buttons 88×40 px, chip row horizontal scroll (654/390), document
    scrollWidth 390/390.
  - Editor: light and dark screenshots with demo.js + notes.md tabs and Vim status badge
    (--NORMAL--); the mode observer produced `data-mode` insert/visual with computed badge
    colours rgb(27,127,92) / rgb(107,63,166); dirty dot rgb(255,159,90) + title bullet, undo
    cleared both; `:!ls` still shows the warn banner (refused shell unchanged); mobile 390:
    tabs strip one row (scrollWidth 390 = clientWidth 390), close targets 28×28, status bar
    30 px, document width 390; reduced-motion emulation gives 0 s transitions on tabs/chips/
    windows; tab focus ring solid 2 px accent offset -2 px; zero console errors/warnings on
    a clean load; mobile terminal/editor screenshots captured in both themes.
- **Phase 3 visual pass verified in the browser** (headless Chromium, desktop 1280×800 +
  mobile 390×844, light + dark toggled through Settings): screenshots reviewed for Files
  grid/list/Trash (light + dark), Preview image/PDF/Markdown/text/ZIP/details (light; dark for
  image/Markdown/text/ZIP/details), System top cards + storage breakdown (light + dark),
  Settings appearance/editor+terminal/storage/audit/registry+About (light) and appearance/
  audit (dark), plus mobile Files/System/Settings in both themes. Measured: Files body
  648/844 = 76.8% of the mobile viewport; 390 px doc scrollWidth 390/390 and per-element
  overflow sweeps clean in Files (2-row wrapped toolbar, 34 px nav buttons, cards 119 px),
  System (cards stack to 1 column <480 px, legend 1 column, scrollWidth 380 = clientWidth),
  Settings (set scrollWidth 380 = clientWidth, rows column, switches 46×28, segmented buttons
  50×36, wallpaper thumbs 113×71 in a 3-column grid) and Preview Markdown/text (390 px:
  header wraps, content widths 380/380 and 368/368, no doc overflow); Preview header tools
  wrap and keep the accent download button; wrap-off makes the long line scroll inside
  `.pv-text` (pre 1633 > client 692) while document width stays 1280; Markdown find marks use
  white-on-accent active state; zero console errors/warnings on a clean load; focus-visible
  rings verified on crumb, list header button, Files body, arrow-selected row, wrap button,
  zoom button, download link, swatch, wallpaper thumb, seg button, switch, audit refresh
  button and inputs/selects (accent border + 3 px ring after the 0.15 s transition);
  reduced-motion emulation gives 0 s transitions on rows/swatches/thumbs/meter fills; audit
  rejected row shows danger result text + 3 px inset rule with the toolbar `position: sticky`.
- **Phase 3 review pass verified in the browser** (headless Chromium 1280×800, light + dark
  via Settings): keyboard Space press on a primary accent button computed background
  `rgb(0, 107, 255)` with white text (4.62:1, `:active` true, `:hover` false — no fallback to
  the surface fill); dark hover on the custom-wallpaper delete badge computed
  `rgb(30, 25, 21)` on `rgb(255, 155, 138)` (8.55:1) with the light hover unchanged
  (6.54:1); a `.pv-ctrl` seek slider computes to 4 px; harness 198/198 at that pass.
- **Settings redesign verified in the browser** (headless Chromium 1280×800 + 390×844, light +
  dark via the Settings theme seg, throwaway instance pre-seeded with a legacy layout.json
  containing `system` in iconPositions/pinnedApps/windows): desktop icons, dock and launcher
  show 5 apps (system absent) and `/api/layout` returns the sanitized
  `{iconPositions:{}, pinnedApps:['files','settings'], windows:[]}`; the status-summary quick
  action opens Settings at 940×640 on ระบบ (sidebar 212 px, title ระบบ, `aria-current="page"`
  on ระบบ, 2 sparkline placeholders → 2 SVGs after ~3 s, 3 storage rows, 8 legend items, a
  largest-file row after writing a file, live source/updated labels); sidebar mouse + keyboard
  (ArrowUp moved focus and the roving tab stop without activating, Home/End jumped, Enter
  activated รูปลักษณะ and focused the detail section; focused item has a 2 px solid accent
  outline; search `บันทึก` left only บันทึกกิจกรรม with its tab stop, `zzz` showed the
  no-result text, ArrowDown from search entered the list); each pane rendered saved state
  correctly (6 appearance rows with theme/dock pressed states, editor 3 switches + tab seg,
  terminal 14 px + chips, audit 13 rows + limit select kept focus while refilling, registry 5
  cards files/terminal/editor/preview/settings, About 12 lines with the 5-app list);
  round-trips: editor Vim switch Space twice survived re-render with focus on the switch,
  theme seg toggled light↔dark, font-size 1.15 previewed live then saved and reset, accent
  swatch 2 saved #E06D2A then back to #006BFF, wallpaper upload showed the custom tile
  selected + toast, delete removed it and fell back to cream; audit sticky bar stayed at the
  pane-body top (0 px) while scrolled at the 560×380 minimum window size; the last pane was
  remembered in `localStorage['muse-settings-pane']` (`system`) after close/reopen, and the
  quick action while open on รูปลักษณะ retargeted the existing window to ระบบ and focused the
  pane; polling probe: ระบบ active + focused made 1 status fetch per 2 s, blurring to a Files
  window made 0 fetches in 2.3 s, refocus made 1 fetch within 500 ms, and after closing
  Settings there were 0 fetches in 2.3 s; mobile 390×844: full-screen window, sidebar
  390×55 sticky row (search hidden), tab strip scrollWidth 749 vs 374 client (one scrollable
  row), items 38 px tall, detail 390×741, pane body scrolls; document and per-element overflow
  sweeps clean (390/390) on all 7 panes, plus desktop 1280 px and 560×380 minimum-window sweeps
  (only intentional ellipsis on `.aud-act`); zero console errors/warnings.
- **About / version page verified in the browser** (headless Chromium 1280×800 + 390×844,
  light + dark via the Settings theme seg, throwaway instance): the lock screen shows the
  footer `Muse OS — v1.0.0` before login (captured in both themes); Settings → เกี่ยวกับ
  rendered live `/api/about` values (Muse OS · v1.0.0, build guide/spec 1.0.0, Node version
  matching the running server, platform/arch from the process, server start time, server
  uptime labelled as the Muse OS server process not host uptime, upload ≤ 256 MiB/file,
  text edit ≤ 2 MiB, ZIP ≤ 256 MiB / 2,000 entries, quota basis
  half-of-runtime-filesystem, changelog version chip with the Phase 1–4/hardening/visual/
  redesign/About bullets, 4 licence rows including Geist "see upstream font licence",
  8 disclosures, no http(s) text in the pane); the copy button copied the plain-text summary
  via `navigator.clipboard` (clipboard content matched, toast `คัดลอกข้อมูลเวอร์ชันแล้ว`),
  then with `navigator.clipboard.writeText` stubbed to reject the textarea + `execCommand`
  fallback still copied the identical summary and toasted; measured contrast light / dark:
  hero tagline 4.78 / 5.81, headings 12.22 / 11.73, key labels and licence values 5.17 /
  6.05, list text 12.22 / 11.73, copy button 12.22 / 11.73, badge 5.93 / 6.59, note 5.17 /
  6.05; mobile 390×844 About pane: window 390×844, sidebar strip 390×55, copy button 330×38
  full-width, hero 356×137, six sections 356 wide, document 390/390 and per-element
  overflow sweep clean; zero console errors/warnings. A post-edit re-check after moving the
  footer to `BUILD_VERSION` and refining the Markdown disclosure string confirmed the lock
  footer, all six sections and the updated disclosure on a fresh instance with a clean
  console.
- **Terminal host + fastfetch verified in the browser** (headless Chromium 1280×800 +
  390×844, Settings light + dark via the theme seg, throwaway instance with assistantName
  Nanako / terminalUsername owner): initial prompt `owner@nanako:v:/$`; Settings → เทอร์มินัล
  field showed label `ชื่อโฮสต์ในเทอร์มินัล`, hint, placeholder `nanako`, empty value; invalid
  `Bad Host` showed the Thai error toast and reverted (to empty, and to the saved `rockpi-4a`
  on a second attempt); saving `rockpi-4a` persisted via `/api/settings` and the already-open
  terminal prompt updated to `owner@rockpi-4a:v:/$` on the next `hostname` (output
  `rockpi-4a`) without reload; clearing the field via UI saved `''` and the next commands
  showed `owner@nanako:v:/$` + `hostname` output `nanako`; `fastfetch` desktop rendered the
  block "M" + peach dot in ANSI light blue/blue/peach with bold spans, side-by-side with the
  aligned info list (Muse OS v1.0.0 (build guide/spec 1.0.0), Host, User / Session, Uptime
  (/proc/uptime), CPU cores/load/sampled %, Memory + swap, Workspace + basis, Runtime FS
  totals without a host path, Runtime Node+kernel (os.release)), rendered line count equals
  text line count (no wrapping); at 390×844 the compact stacked layout showed a 5-row emblem
  above wrapped info (27 text lines = 27 rendered lines, max line 41 cols, hyphen-aware
  wrap), terminal scrollWidth 380 = clientWidth 380, document 390/390, per-element overflow
  sweep clean; screenshots reviewed: Settings → เทอร์มินัล field light + dark, fastfetch
  desktop (with custom-host prompt) and 390 px, fastfetch desktop full output; zero console
  errors/warnings.
- **Owner-retest pending**: real phone touch (long-press, sheets, keyboard, the Settings
  horizontal tab strip), typing feel and Thai IME in Monaco, contrast comfort in both themes
  (including the new wallpapers/icons on a real display), clipboard copy from the About pane
  on the owner's real LAN origin (bare HTTP → textarea fallback), `fastfetch` at larger
  terminal font sizes on a real phone, playback with real media files and a browser with
  codecs, large ZIP export (hundreds of MB) over the LAN, multi-hour sessions, and the
  Phase 3 + Settings redesign + About + terminal visuals on a real display/touch device.
