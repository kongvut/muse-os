# AGENTS.md — Muse OS (Hermes build)

Working notes for coding agents (qwen code, Hermes, or any assistant) editing this repo.

This repo is a **fork of `fuzionix/muse-os` (tag 1.0.0)**. `main` mirrors upstream; the
**`hermes`** branch holds our standalone implementation of the four BUILD.md phases:

- `app/server/*.mjs` — dependency-free Node HTTP server (declared actions only).
- `app/web/` — vanilla ES-module frontend (no build step for app code): desktop shell,
  window manager, Files, Terminal, Editor (Monaco + monaco-vim, bundled locally),
  Preview, Settings (sidebar + detail panes; includes the ระบบ/System pane).
- `app/web/vendor/editor/` — built Monaco bundle + 5 same-origin workers (committed);
  rebuilt with `scripts/build-editor.mjs` (esbuild).
- `tests/acceptance.mjs` — 223-check harness (spawns a throwaway instance on a temp dir).
- `docs/CONFORMANCE.md` — spec mapping, honest disclosures, verification split.
- `docs/CHANGELOG.md` — owner-facing summary of the v1.0.0 build (parsed by `/api/about`).

**Upstream documents are read-only for us:** do not edit `BUILD.md`, `SPEC.md`,
`README.md` or `LICENSE`. Our own docs live in `docs/`.

## What this thing is (and is not)

A desktop-style, owner-only **Muse Space**: a virtual workspace (`v:/`) with Files,
an allowlisted English terminal, Monaco editor, previews, live system status, Trash,
download/ZIP export and settings. It is **not** a real OS, not SSH, and not a shell —
nothing in the app may reach the host shell, host filesystem, package managers or the
network at runtime.

## Commands

```bash
node app/server/server.mjs          # run (uses DATA_DIR + config.json; MUSE_DATA_DIR, PORT, HOST env overrides)
node tests/acceptance.mjs           # 223 checks — must stay green after any change
npm install && npm run build:editor # rebuild vendor/editor (dev deps only; server has zero deps)
node scripts/build-editor.mjs       # same as above + CDN / importScripts guard
```

Runtime data lives **outside the repo** (default `~/.local/share/muse-os`: `config.json`,
`auth.json`, `owner-passphrase.txt`, `settings.json`, `layout.json`, `terminal.json`,
`audit.ndjson`, `workspace/`, `uploads/`, `wallpapers/`). Never commit instance data,
passphrases or tokens; keep `AGENTS.md` and code free of personal values (BUILD.md §1.6).

## Hard rules — do not bend without explicit owner approval

These are BUILD.md §8 security invariants; every route depends on them:

1. **Owner gate on every action** — `server.mjs` rejects everything except `/api/session`
   and `/api/login` without an owner session cookie. Never weaken or bypass it.
2. **No shell, ever** — `terminal.mjs` tokenises input and dispatches to pre-implemented
   handlers. Never pass text to `child_process`, `exec`, `eval` or a shell; never add
   `;`, pipes, redirection, expansions or wildcards.
3. **Path safety** — all paths are logical `v:/…` parsed by `store.parseVPath`/`absPath`;
   no `..` escape, no absolute host paths, no symlinks created or followed.
4. **Write confinement** — writes only land in the virtual workspace, settings, layout,
   terminal sessions, custom wallpapers, audit log. No host writes anywhere.
5. **Upload safety** — blocklist names + content sniffing (MZ/ELF/shebang/private keys),
   size/quota pre-flight, atomic commit, files served `text/plain` or `nosniff` media
   types — never script-capable content types.
6. **CSP `self` only, no CDN at runtime** — bundle vendor code locally; no `importScripts`
   worker bootstrap; workers must be same-origin files. `scripts/build-editor.mjs` has a
   guard for this — keep it passing. `node_modules/` is dev-only (not committed).
7. **Audit log** — writes, uploads, settings/layout saves, terminal write commands and
   rejected attempts are logged (action, target, result); file contents are never logged.
8. **Limits** — quota, per-file caps, output caps, search caps, ZIP caps (stored zip,
   method 0, no compression — disclosed), rate limit on mutating requests.
9. **Honest labels** — every system figure names its source and capture time; unavailable
   figures say so (`host:/` is reported unavailable — do not fake a host location).

If a task seems to require changing any of the above, stop and ask the owner.

## Conventions

- **Language**: UI strings are Thai; the **Terminal is English-only** (commands, help,
  errors) regardless of the UI language. Code, comments and docs are English.
- **Frontend**: plain ES modules in `app/web/js/` (no framework, no bundler). Server is a
  thin request handler — the client never touches the host filesystem.
- **Apps are registry entries**: manifest fields (`id`, `name`, `icon`, `singleton`,
  `width`, `height`, `minWidth`, `minHeight`, `opensFileTypes`, `open`) live in `APPS`
  (`app/web/js/main.js`); add icon art in `icons.js`; Settings → About lists the registry
  automatically. Validation lists (`layout.mjs`, server settings) may need the new id.
- **Editor**: Monaco 0.58 + monaco-vim 0.4.4 bundled via esbuild; one tab per file path;
  saving is version-checked (`POST /api/fs/write`, 409 carries `currentVersion`); drafts
  are recoverable and always labelled as drafts; `:!command` is refused.
- **Files/views**: Workspace, Recent and Trash are read-only views except for the
  Trash-specific actions (restore / permanent delete / empty). Collisions everywhere use
  Keep both / Replace / Cancel — nothing is silently overwritten.
- **Tests first**: after behaviour changes run `node tests/acceptance.mjs` (all 223 checks)
  and update the harness when you add endpoints or rules. For UI changes, verify in a real
  browser (desktop + 390 px mobile, light + dark) with zero console errors, and report
  separately what was harness-verified, browser-verified and what still needs the owner.
- **Docs**: keep `docs/CONFORMANCE.md` current (mapping, disclosures, verification split).
  Disclose limits plainly rather than hiding them (e.g. stored zip, no host mount,
  Markdown subset renderer, single-tab-per-file).
- **Housekeeping**: don't commit `node_modules/`, temp files or instance data. Throwaway
  scripts belong outside the repo.

## Common traps (learned)

- Monaco model attach must wait for both the vendor module and the file read (either order);
  initialisation failures must render an in-editor error, not a blank surface.
- Terminal input must never be disabled while a command runs (focus loss); refocus only
  when the terminal window itself is focused so other apps keep focus.
- Vim ex commands are registered via `VimMode.Vim.defineEx(name, prefix, fn)`; `prefix` must
  be a prefix of `name` (e.g. `qall` / `qa`), otherwise registration throws.
- CSS `[hidden]` is overridden by class display rules — the global
  `[hidden] { display: none !important }` rule is intentional.
- `GET /api/zip` builds the archive twice-read (CRC pass, then stream) with an exact
  `Content-Length`; keep the entry/byte caps enforced before any bytes are sent.
- Quota usage **includes** Trash bytes; storage breakdown categories (incl. trash) must sum
  to `usedBytes` — `/api/storage` returns `trashBytes` / `nonTrashBytes` for that check.
- Retired app id `system` (merged into the Settings → ระบบ pane) is tolerated as a legacy
  layout entry in `layout.mjs` (dropped on load and in patches); genuinely unknown ids still
  return 400.
- Settings pane state is remembered in `localStorage` (`muse-settings-pane`), never in
  `layout.json`; the ระบบ pane polls `/api/status` only while that pane is active, the
  Settings window is focused and the document is visible.
