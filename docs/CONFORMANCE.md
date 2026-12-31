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
  server.mjs   routes, owner gate, rate limit, CSP, static frontend
app/web/      frontend (vanilla ES modules; nothing external)
  index.html · css/app.css · js/{api,icons,wm,ui,files,preview,settings,terminal,editor,main}.js
  assets/fonts (Geist, Geist Mono woff2) · assets/wallpapers (5 svg presets)
  vendor/editor/  built Monaco 0.58 + monaco-vim bundle (muse-editor.js/css, 5 workers,
                  codicon font) — rebuilt with `npm run build:editor`
scripts/editor-entry.js · scripts/build-editor.mjs   vendor bundle entry + esbuild build
tests/acceptance.mjs   136-check harness: launch temp instance, exercise actions + security
```

Data lives outside the repo at `~/.local/share/muse-os` (override: `MUSE_DATA_DIR`):
`config.json`, `auth.json`, `owner-passphrase.txt` (0600), `settings.json`,
`layout.json`, `audit.ndjson`, `workspace/` (`v:/`), `uploads/`.

## Phase status

| Phase (BUILD §4) | Scope | Status |
|---|---|---|
| **Phase 1** | shell + WM, Files (browse/list/grid/sort/search/rename/copy/move/create), upload (picker + drag-drop, quota + type checks), Preview (image/PDF/text), owner check on every action, audit log, appearance settings subset | **built** |
| **Phase 2** | Terminal (English-only allowlist, multiple sessions, cwd + history server-side), Monaco 0.58 + monaco-vim bundle local (tabs, Vim, conflict-safe save, drafts), file-type routing from Files and Terminal, editor/terminal settings, `POST /api/fs/write` with version check | **built** |
| Phase 3 | System charts/breakdown, full Settings, Recent, layout restore, accessibility pass | not built |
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
- **Custom wallpaper upload**, window-layout restore, Recent, Trash UI, download, ZIP, System
  charts, Markdown/video/ZIP preview: deferred to their phases per BUILD §4.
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

## Verification split (BUILD §9.4)

- **Harness-verified** (`node tests/acceptance.mjs`, 136/136): everything from Phase 1 (owner
  gate, files, sort/search, collisions, path safety, uploads/blocklist/sniffing/quota, settings,
  layout, audit, CSP/static bundling) plus Phase 2: write endpoint (create → v1, version bump,
  stale 409 with currentVersion, force override, 404 without create, 413 over 2 MiB), terminal
  session/prompt, grammar refusals (`;` `>` `|` `$` `*`, non-allowlisted `python`/`sudo`,
  `../../etc/passwd` escape, `host:/`), Linux-faithful file commands (mkdir, cp -r, mv, rm/rmdir
  errors, tree, find -name, head/tail, grep -n, wc, cat, df -h, free -h, quota, status, history,
  open, edit, help <cmd>), independent sessions + persisted history, completion, vendor assets
  served, bundle guard (no CDN host, no importScripts call), editor/terminal settings validation,
  audit coverage (terminal writes + rejections, no contents).
- **Browser-verified** (headless Chromium, desktop + 390×844 mobile, light + dark):
  - Phase 1 re-passed: boot/login, Files, drag-drop upload, Preview, settings, WM, mobile.
  - Terminal: opens with `kongvut@nanako:v:/$`; chips run and refocus the input; `+ session`
    opens a second session with independent cwd (t1 stayed at v:/ while t2 cd'd into a subfolder);
    history restored notice after reload; input stays focused after every command; opening the
    Editor from `edit hello.txt` is not stolen back by the terminal; `ls -l`/`cat` output
    correct; mobile 390 px shows the key row (Tab / Ctrl+C / ↑ / ↓) with no horizontal scroll.
  - Editor: content visible after `edit hello.txt` (screenshot-checked: line numbers, text,
    Vim `--NORMAL--`); Vim `i` → typing → `Esc` → `:w` saved v1→v2; `gg dd` edited line and
    `Ctrl+S` saved → v3; `:!ls` shows the refusal banner; external write while the tab was open
    raised the conflict dialog (Reload / Save as copy / Overwrite / Cancel) and Reload restored
    v4 from the server; dirty-close prompt (Save all / Discard / Cancel) kept the window open on
    Cancel; a 1.5 s artificially delayed file read after Monaco was already loaded still attached
    the model correctly (race-safe); second tab + switching works; mobile 390 fills the screen in
    dark theme (monaco background `rgb(42, 35, 28)`), tab row is a single 33 px line.
  - Zero console errors / uncaught rejections in every step above.
- **Owner-retest pending**: typing feel and Thai IME inside Monaco, real phone keyboard
  behaviour, Vim motions beyond the tested set, long editing sessions, contrast comfort in both
  themes, terminal readability at the chosen font size, pointer drag/resize and touch targets.
