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
  server.mjs   routes, owner gate, rate limit, CSP, static frontend
app/web/      frontend (vanilla ES modules, no build step, nothing external)
  index.html · css/app.css · js/{api,icons,wm,ui,files,preview,settings,main}.js
  assets/fonts (Geist, Geist Mono woff2) · assets/wallpapers (5 svg presets)
tests/acceptance.mjs   65-check harness: launch temp instance, exercise actions + security
```

Data lives outside the repo at `~/.local/share/muse-os` (override: `MUSE_DATA_DIR`):
`config.json`, `auth.json`, `owner-passphrase.txt` (0600), `settings.json`,
`layout.json`, `audit.ndjson`, `workspace/` (`v:/`), `uploads/`.

## Phase status

| Phase (BUILD §4) | Scope | Status |
|---|---|---|
| **Phase 1** | shell + WM, Files (browse/list/grid/sort/search/rename/copy/move/create), upload (picker + drag-drop, quota + type checks), Preview (image/PDF/text), owner check on every action, audit log, appearance settings subset | **built** |
| Phase 2 | Terminal (English allowlist), Monaco editor + Vim, host read-only location | not built |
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
| §6.7 Settings subset (theme, accent, wallpaper, font scale, animations, dock position) | `settings.js` + `settings.mjs` validation |
| §8.1 owner-only (locked screen, action-layer check) | `auth.mjs`, owner gate in `server.mjs` |
| §8.3/8.4 path safety + write confinement (v:/ only; no host mount) | `store.mjs`; `hostReadOnlyMount: auto` → no host location shown |
| §8.5 upload safety (never script-capable; served `text/plain` / nosniff) | `server.mjs publicMimeFor`, HTML/SVG served as text |
| §8.6 limits (quota, per-file cap, search cap 200, upload expiry 1h, 8 MiB chunks, rate limit) | `store.mjs MAX_RESULTS`, `uploads.mjs`, `server.mjs` |
| §8.7 audit log (no contents) | `audit.mjs` |
| §8.9 honest scope (About text, no fake host data, no sample files) | workspace starts empty; `settings.js` About |
| §9.1 CSP + local bundling; no CDN, no `importScripts` | CSP header in `server.mjs`; fonts + svg local; harness greps assets |
| §9.5 no background daemon in the page; server acts on request only | server is request-driven; shell polls status 30 s |

## Honest gaps / disclosures (Phase 1)

- **Host read-only (`host:/`)**: not exposed; `hostReadOnlyMount: auto` resolves to "no host
  location" because this standalone runtime does not expose a host scope. Nothing is faked.
- **Owner auth**: the Muse Space runtime normally provides the owner session. This standalone
  build implements it with a passphrase hash in `auth.json` (scrypt, salt) and an HttpOnly cookie;
  the plaintext is written once to `owner-passphrase.txt` (0600) on the host only.
- **Custom wallpaper upload**, window-layout restore, Recent, Trash, download, ZIP, Terminal,
  Editor, System charts, Markdown/video preview: deferred to their phases per BUILD §4.
- **Folder drag-and-drop** is not supported; the Files drop zone says so instead of failing silently.
- **Settings** are persisted server-side and validated; invalid values are rejected and the
  previous value kept.
- **No Monaco / no workers** in Phase 1 (no editor yet) → worker-limit disclosure will apply in Phase 2.

## Verification split (BUILD §9.4)

- **Harness-verified** (`node tests/acceptance.mjs`): 65/65 checks — owner gate (13), files,
  sort/search, collisions, path safety, uploads (blocklist, sniffing, limit, quota), settings,
  layout, audit, CSP/static safety.
- **Browser-verified** (headless Chromium, desktop 800×… and 390×844 mobile, light+dark):
  boot without console errors; lock → login; desktop icons/dock/launcher search; Files window,
  new folder dialog, drag-drop upload of text/png/pdf, rename (F2), copy→paste collision dialog,
  image preview (dimensions), PDF embed, settings theme change persists after reload, WM
  minimize/restore/maximize, mobile full-screen window with no horizontal scroll, files body ~77%
  of viewport height. No console errors observed in any of those steps.
- **Owner-retest pending**: real pointer drag/resize, touch targets, contrast/a11y pass,
  typing in Thai IME fields, real-device mobile keyboard behaviour, long session usage.
