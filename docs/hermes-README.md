# Hermes build of Muse OS (Phase 1)

Standalone implementation of the Muse OS 1.0.0 build guide (see `BUILD.md` / `SPEC.md`,
pinned tag 1.0.0). Nothing in the upstream guide is modified; this branch adds `app/`, `tests/`
and `docs/CONFORMANCE.md` only.

## Run

Requires Node ≥ 20, no npm dependencies.

```bash
# first boot creates DATA_DIR (~/.local/share/muse-os) with config + owner passphrase
node app/server/server.mjs            # http://127.0.0.1:9130 by default (config.port/host)

# optional first-boot personalisation (used only when config.json does not exist yet)
MUSE_ASSISTANT_NAME=Nanako MUSE_USER_NAME=Kongvut \
MUSE_TERMINAL_USER=kongvut MUSE_LOCALE=th \
node app/server/server.mjs
```

Owner passphrase: written once to `DATA_DIR/owner-passphrase.txt` (mode 600) — read it on the host,
enter it on the lock screen. Reset with:

```bash
node -e "import('./app/server/auth.mjs').then(a => a.setPassphrase('new-passphrase'))"
```

Data layout (`DATA_DIR`): `config.json`, `auth.json`, `owner-passphrase.txt`, `settings.json`,
`layout.json`, `audit.ndjson`, `workspace/` (`v:/`), `uploads/`.

## Editor vendor bundle

The Editor uses Monaco 0.58 + monaco-vim, bundled locally into `app/web/vendor/editor/`
(no CDN at runtime, no importScripts worker bootstrap, workers are same-origin module files).
Rebuild after changing the versions:

```bash
npm install                # devDependencies only (esbuild, monaco-editor, monaco-vim)
npm run build:editor       # writes vendor/editor + runs the CDN/importScripts guard
```

The server itself has no npm dependencies; `node_modules/` is only needed for the rebuild.

## Test

```bash
node tests/acceptance.mjs     # spawns a throwaway instance, 223 checks through Phase 4 + Settings redesign + About page + terminal host/fastfetch
```

## Conformance & gaps

See `docs/CONFORMANCE.md` (mapping, verification split, honest disclosures).
