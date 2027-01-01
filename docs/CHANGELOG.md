# Changelog — Muse OS (Hermes build)

Owner-facing summary of this standalone Muse OS 1.0.0 build. There is one versioned build
(no dated release history); each entry describes what shipped in this branch.

## v1.0.0

- Phase 1 — desktop shell, Files (browse, grid/list, sort, search, rename, copy/move, create,
  upload with quota + type checks, drag-drop), Preview (image, PDF, text), owner passphrase
  gate on every action, audit log, appearance settings, lock screen, dock and launcher.
- Phase 2 — allowlisted English-only Terminal (no shell; safe commands incl. ls, cd, cat,
  mkdir, rm to Trash, status) and Monaco Editor (Monaco 0.58 + monaco-vim 0.4.4 bundled
  locally, version-checked saves, draft recovery, `:!command` refused).
- Phase 3 — System app (CPU, memory, uptime, storage cards with honest sources and capture
  times), full Settings (appearance, editor, terminal, storage, audit, registry), Recent,
  layout restore and an accessibility pass.
- Phase 4 — Trash end-to-end (restore, permanent delete, empty; counted in quota), download,
  ZIP export + ZIP listing (stored, method 0 — no compression), Markdown preview (sanitised
  subset renderer, image placeholders), audio/video preview, app registry.
- Hardening — CSP-safe same-origin editor workers (no `importScripts` bootstrap, no CDN),
  desktop-only layout saves, session/terminal UX fixes from owner walkthroughs.
- Visual passes — illustrated cutout app icons and wallpapers; shell + lock polish; Terminal
  prompt/ANSI palette and Editor themes; Files, Preview, System and Settings polish.
- Settings redesign — macOS-style sidebar + detail panes, the former System app merged into
  the ระบบ pane with focus-gated ~2 s polling, storage panel folded in, sparkline placeholder.
- About / version page — `GET /api/about` (owner-gated), this changelog, the เกี่ยวกับ pane
  (version, runtime, limits, changelog, licences, disclosures, copy-to-clipboard) and the
  lock-screen version footer.
- Terminal enhancements — configurable terminal prompt host name (`terminalHost`, falls back
  to the assistant name) used by the prompt, `hostname` and `status`, plus a friendly
  `fastfetch` command with an original Muse OS ANSI emblem and an honest system summary
  (desktop side-by-side, compact stacked layout on narrow terminals).
- Disclosed limits — host:/ is unavailable; ZIP export is stored (no compression); the Editor
  opens one tab per file; Markdown preview is a subset renderer with image placeholders;
  layout restore covers saved Files/Terminal/Editor windows only.
