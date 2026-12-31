// Builds the local vendor editor bundle (Monaco 0.58 ESM + monaco-vim) into
// app/web/vendor/editor/. Everything is served from 'self'; no CDN at runtime.
// Usage: npm run build:editor   (node scripts/build-editor.mjs)
import esbuild from 'esbuild';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'app', 'web', 'vendor', 'editor');
const NM = path.join(ROOT, 'node_modules');

// monaco-vim 0.4.4 imports 'monaco-editor/esm/vs/...' paths, but the published
// package.json exports map only accepts 'monaco-editor/<subpath>'. Remap them.
const monacoEsmPaths = {
  name: 'monaco-esm-paths',
  setup(build) {
    build.onResolve({ filter: /^monaco-editor\/esm\// }, (args) => {
      const rest = args.path.slice('monaco-editor/esm/'.length);
      return { path: path.join(NM, 'monaco-editor', 'esm', rest.endsWith('.js') ? rest : `${rest}.js`) };
    });
  },
};

const common = {
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  minify: true,
  legalComments: 'none',
  plugins: [monacoEsmPaths],
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
};

await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });

// 1. main editor bundle (esbuild emits muse-editor.js + muse-editor.css + font/asset files)
await esbuild.build({
  ...common,
  entryPoints: [path.join(ROOT, 'scripts', 'editor-entry.js')],
  outdir: OUT,
  entryNames: 'muse-editor',
  loader: { '.ttf': 'file', '.woff': 'file', '.woff2': 'file', '.svg': 'file' },
  assetNames: 'assets/[name]-[hash]',
});

// 2. the editor worker (word-based suggestions etc.) as its own local module worker
await esbuild.build({
  ...common,
  entryPoints: [path.join(NM, 'monaco-editor', 'esm', 'vs', 'editor', 'editor.worker.js')],
  outdir: OUT,
  entryNames: 'editor.worker',
});

// 3. language service workers. Monaco's bundled managers spawn them with
//    new Worker(new URL('css.worker.js', import.meta.url), {type:'module'}), so the
//    files must sit next to muse-editor.js with exactly these names.
for (const [name, rel] of [
  ['css.worker', 'vs/language/css/css.worker.js'],
  ['html.worker', 'vs/language/html/html.worker.js'],
  ['json.worker', 'vs/language/json/json.worker.js'],
  ['ts.worker', 'vs/language/typescript/ts.worker.js'],
]) {
  await esbuild.build({
    ...common,
    entryPoints: [path.join(NM, 'monaco-editor', 'esm', rel)],
    outdir: OUT,
    entryNames: name,
  });
}

const files = await fs.readdir(OUT);
console.log('\nvendor/editor output:');
for (const f of files) {
  const st = await fs.stat(path.join(OUT, f));
  console.log(`  ${f}  ${(st.size / 1024).toFixed(1)} KiB`);
}

// 4. guard: no CDN hosts in built output, and no importScripts worker bootstrap
//    (Monaco's own feature-detection reads like `typeof importScripts == "function"`;
//    TypeScript's bundled lib .d.ts strings mention importScripts( as text; the only
//    real call in ts.worker.js is behind the customWorkerPath option, which we never set.)
const CDN = /(unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com|googleapis\.com|gstatic\.com|esm\.sh|skypack\.dev|cdn\.)/i;
let cdnHits = [];
let importScriptsCalls = [];
const bundleFiles = (await fs.readdir(OUT)).filter((x) => /\.(js|css)$/.test(x));
for (const f of bundleFiles) {
  const txt = await fs.readFile(path.join(OUT, f), 'utf8');
  for (const m of txt.matchAll(/https?:\/\/[^\s"'`)]+/g)) if (CDN.test(m[0])) cdnHits.push(`${f}: ${m[0]}`);
  for (const m of txt.matchAll(/importScripts\s*\(/g)) {
    const ctx = txt.slice(Math.max(0, m.index - 300), m.index + 300);
    const benign = ctx.includes('customWorkerPath') || ctx.includes('declare function importScripts') || ctx.includes('importScripts()');
    if (!benign) importScriptsCalls.push(`${f}:${m.index}`);
  }
}
console.log(`\nCDN host references: ${cdnHits.length}`);
for (const h of cdnHits.slice(0, 10)) console.log('  ' + h);
console.log(`worker-bootstrap importScripts calls: ${importScriptsCalls.length}`);
for (const h of importScriptsCalls) console.log('  ' + h);
const css = await fs.readFile(path.join(OUT, 'muse-editor.css'), 'utf8');
const cssExternal = [...css.matchAll(/url\(\s*["']?([^)"']+)/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:') && !u.startsWith('assets/'));
console.log(`external CSS url() entries: ${cssExternal.length}`, cssExternal.slice(0, 5).join(' '));
if (cdnHits.length) {
  // CSS/JS may carry documentation links; only failing on CDN hosts
  console.error('\nguard failed: CDN host reference found');
  process.exit(1);
}
if (importScriptsCalls.length) { console.error('\nguard failed: worker bootstrap importScripts call'); process.exit(1); }
console.log('guard ok: no CDN hosts, no importScripts worker bootstrap');
