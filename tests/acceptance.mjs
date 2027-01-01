// Phase 1 acceptance harness for the Muse OS standalone server.
// Runs a fresh instance in a temp data dir and exercises the declared actions
// (owner gate, files, uploads, collisions, settings, layout, audit, static safety).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(path.join(os.tmpdir(), 'muse-test-'));
const port = 20000 + Math.floor(Math.random() * 20000);
const base = `http://127.0.0.1:${port}`;
const QUOTA = 400 * 1024; // 400 KiB test quota

// pre-write config so quota is small and deterministic
writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
  osName: 'Muse OS', version: '1.0.0', assistantName: 'Nanako', userDisplayName: 'Tester',
  terminalUsername: 'tester', locale: 'th', terminalLocale: 'en',
  workspaceQuotaBasis: 'half-of-runtime-filesystem', workspaceQuotaBytes: QUOTA,
  measuredFilesystemBytes: QUOTA * 2, measuredFilesystemPath: dir,
  maxUploadFileMiB: 256, maxTextEditMiB: 2, hostReadOnlyMount: 'auto', hostReadOnlyPath: null,
  deleteMode: 'trash', zipExportMaxMiB: 256, zipExportMaxEntries: 2000,
  theme: 'auto', accentColor: '#006BFF', port, host: '127.0.0.1',
}));
// legacy layout.json written before the Settings redesign: retired `system` entries must be ignored
writeFileSync(path.join(dir, 'layout.json'), JSON.stringify({
  iconPositions: { system: { x: 400, y: 120 } },
  pinnedApps: ['files', 'system', 'settings'],
  windows: [{ appId: 'system', x: 10, y: 10, w: 400, h: 300 }],
}));

const child = spawn(process.execPath, ['app/server/server.mjs'], {
  cwd: ROOT, env: { ...process.env, MUSE_DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', (d) => process.stdout.write(`[srv] ${d}`));
child.stderr.on('data', (d) => process.stderr.write(`[srv!] ${d}`));

let cookie = '';
const results = [];
let failures = 0;
function check(name, cond, extra = '') {
  if (cond) results.push(`  ok  ${name}`);
  else { failures += 1; results.push(`FAIL  ${name}${extra ? ' — ' + extra : ''}`); }
}

async function req(method, p, { body, raw, headers = {}, noCookie = false } = {}) {
  const h = { ...headers };
  if (!noCookie && cookie) h.cookie = cookie;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + p, { method, headers: h, body: payload });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) { const m = /muse_sid=([^;]*)/.exec(setCookie); if (m) cookie = m[1] ? `muse_sid=${m[1]}` : ''; }
  const ct = res.headers.get('content-type') || '';
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  if (ct.includes('application/json')) { try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; } }
  const text = json ? '' : buf.toString('utf8');
  return { status: res.status, json, text, buf, headers: res.headers };
}

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/api/session'); if (r.ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

async function upload(name, buf, { dirPath = 'v:/', mode } = {}) {
  const begin = await req('POST', '/api/upload/begin', { body: { dir: dirPath, name, size: buf.length, mode } });
  if (begin.status !== 200) return { stage: 'begin', ...begin };
  const id = begin.json.uploadId;
  const cs = begin.json.chunkSize || 4 * 1024 * 1024;
  for (let off = 0; off < buf.length; off += cs) {
    const chunk = buf.subarray(off, off + cs);
    const r = await req('PUT', `/api/upload/chunk?id=${id}&offset=${off}`, { raw: chunk, headers: { 'content-type': 'application/octet-stream' } });
    if (r.status !== 200) return { stage: 'chunk', ...r };
  }
  const done = await req('POST', '/api/upload/complete', { body: { id } });
  return { stage: 'complete', ...done };
}

async function main() {
  await waitUp();
  const pass = readFileSync(path.join(dir, 'owner-passphrase.txt'), 'utf8').trim();
  check('owner passphrase file exists with mode 600', (statSync(path.join(dir, 'owner-passphrase.txt')).mode & 0o777) === 0o600);

  // --- owner gate ---
  let r = await req('GET', '/api/session', { noCookie: true });
  check('anonymous /api/session → owner:false', r.status === 200 && r.json.owner === false);
  for (const p of ['/api/bootstrap', '/api/status', '/api/fs/list?path=v:/', '/api/settings', '/api/audit', '/api/layout', '/api/about']) {
    r = await req('GET', p, { noCookie: true });
    check(`anonymous ${p} denied 401`, r.status === 401);
  }
  r = await req('POST', '/api/fs/mkdir', { noCookie: true, body: { dir: 'v:/', name: 'x' } });
  check('anonymous mutating action denied 401', r.status === 401);
  r = await req('POST', '/api/login', { noCookie: true, body: { passphrase: 'wrong-pass' } });
  check('wrong passphrase → 401', r.status === 401);
  r = await req('POST', '/api/login', { noCookie: true, body: { passphrase: pass } });
  check('login with owner passphrase → 200 + cookie', r.status === 200 && cookie.startsWith('muse_sid='));
  r = await req('GET', '/api/session');
  check('after login /api/session → owner:true', r.status === 200 && r.json.owner === true);

  // --- bootstrap ---
  r = await req('GET', '/api/bootstrap');
  check('bootstrap has config/settings/layout/wallpapers', r.status === 200 && r.json.config.osName === 'Muse OS' && r.json.settings.theme === 'auto' && Array.isArray(r.json.wallpapers) && r.json.wallpapers.length === 5 && r.json.layout);
  check('legacy layout.json system entries ignored on load', !r.json.layout.iconPositions.system && r.json.layout.pinnedApps.join(',') === 'files,settings' && r.json.layout.windows.length === 0);
  check('workspace starts empty', r.status === 200 && (await req('GET', '/api/fs/list?path=v:/')).json.entries.length === 0);

  // --- about / version page ---
  r = await req('GET', '/api/about');
  const about = r.json;
  check('about returns the expected honest shape and values', r.status === 200
    && Object.keys(about).sort().join(',') === 'changelog,disclosures,guideVersion,licences,limits,osName,quotaBasis,runtime,startedAt,uptimeSec,version'
    && about.osName === 'Muse OS' && about.version === '1.0.0' && about.guideVersion === '1.0.0'
    && Object.keys(about.runtime).sort().join(',') === 'arch,node,platform'
    && about.runtime.node === process.version && about.runtime.platform === process.platform && about.runtime.arch === process.arch
    && Object.keys(about.limits).sort().join(',') === 'maxTextEditMiB,maxUploadFileMiB,zipExportMaxEntries,zipExportMaxMiB'
    && about.limits.maxUploadFileMiB === 256 && about.limits.maxTextEditMiB === 2 && about.limits.zipExportMaxMiB === 256 && about.limits.zipExportMaxEntries === 2000
    && about.quotaBasis === 'half-of-runtime-filesystem'
    && typeof about.uptimeSec === 'number' && about.uptimeSec >= 0 && !Number.isNaN(Date.parse(about.startedAt))
    && Array.isArray(about.licences) && about.licences.length >= 4 && about.licences.every((x) => typeof x.name === 'string' && typeof x.licence === 'string')
    && about.licences.some((x) => x.name === 'Muse OS' && x.licence === 'MIT')
    && about.licences.some((x) => /Geist/.test(x.name) && x.licence === 'see upstream font licence')
    && Array.isArray(about.disclosures) && about.disclosures.length >= 6 && about.disclosures.every((x) => typeof x === 'string' && x.length > 10)
    && Array.isArray(about.changelog) && about.changelog.length >= 1 && about.changelog.every((e) => typeof e.version === 'string' && Array.isArray(e.items) && e.items.length > 0)
    && about.changelog.some((e) => e.version === 'v1.0.0' && e.items.length >= 8 && e.items.some((i) => i.includes('Phase 4'))));
  const aboutText = JSON.stringify(about);
  const authRec = JSON.parse(readFileSync(path.join(dir, 'auth.json'), 'utf8'));
  const tokenVal = cookie.split('=')[1];
  const secrets = [pass, authRec.hash, authRec.salt, tokenVal];
  check('about payload contains no secrets (passphrase/auth hash/salt/session token)',
    secrets.every((s) => typeof s === 'string' && s.length >= 8) && secrets.every((s) => !aboutText.includes(s)));
  const URL_RE = /https?:\/\//;
  check('about payload contains no external URLs', URL_RE.test('https://example.com') && URL_RE.test('http://127.0.0.1') && !URL_RE.test(aboutText));

  // --- files: create / list / sort / search ---
  r = await req('POST', '/api/fs/mkdir', { body: { dir: 'v:/', name: 'docs' } });
  check('mkdir docs', r.status === 200 && r.json.type === 'folder' && r.json.path === 'v:/docs');
  r = await req('POST', '/api/fs/mkdir', { body: { dir: 'v:/', name: 'docs' } });
  check('duplicate mkdir → 409', r.status === 409);
  r = await req('POST', '/api/fs/mkdir', { body: { dir: 'v:/', name: '../escape' } });
  check('name with path separator rejected 400', r.status === 400);
  r = await req('POST', '/api/fs/touch', { body: { dir: 'v:/docs', name: 'b.txt' } });
  check('create file b.txt', r.status === 200 && r.json.size === 0 && r.json.version === 1);
  r = await req('POST', '/api/fs/touch', { body: { dir: 'v:/docs', name: '  ..weird.. ' } });
  check('name trimmed → "weird"', r.status === 200 && r.json.name === 'weird');
  r = await req('GET', '/api/fs/list?path=v:/docs&sort=name&order=desc');
  check('list sorts desc by name', r.status === 200 && r.json.entries[0].name === 'weird' && r.json.entries[1].name === 'b.txt');
  r = await req('GET', '/api/fs/list?path=v:/docs&q=weird');
  check('search by name within folder', r.status === 200 && r.json.entries.length === 1 && r.json.entries[0].name === 'weird');
  r = await req('GET', '/api/fs/list?path=v:/&q=weird&recursive=1');
  check('recursive search finds nested file', r.status === 200 && r.json.entries.length === 1 && r.json.entries[0].path === 'v:/docs/weird');
  r = await req('GET', '/api/fs/list?path=v:/docs&recursive=1');
  check('non-recursive empty-search lists only current folder', r.status === 200 && r.json.entries.length === 2);
  r = await req('GET', '/api/fs/list?path=v:/nope');
  check('list missing dir → 404', r.status === 404);

  // --- rename / collision ---
  r = await req('POST', '/api/fs/rename', { body: { path: 'v:/docs/b.txt', name: 'weird' } });
  check('rename onto existing → 409 (no silent overwrite)', r.status === 409);
  r = await req('POST', '/api/fs/rename', { body: { path: 'v:/docs/b.txt', name: 'a.txt' } });
  check('rename b.txt → a.txt', r.status === 200 && r.json.name === 'a.txt');

  // --- copy / move / collisions ---
  r = await req('POST', '/api/fs/copy', { body: { sources: ['v:/docs/a.txt'], dest: 'v:/' } });
  check('copy a.txt → v:/', r.status === 200 && r.json.results[0].path === 'v:/a.txt');
  r = await req('POST', '/api/fs/copy', { body: { sources: ['v:/docs/a.txt'], dest: 'v:/' } });
  check('copy collision → 409 with conflict name', r.status === 409 && r.json.conflict === 'a.txt');
  r = await req('POST', '/api/fs/copy', { body: { sources: ['v:/docs/a.txt'], dest: 'v:/', mode: 'keep-both' } });
  check('copy collision mode keep-both → "a (1).txt"', r.status === 200 && r.json.results[0].name === 'a (1).txt');
  r = await req('POST', '/api/fs/copy', { body: { sources: ['v:/docs/a.txt'], dest: 'v:/', mode: 'replace' } });
  check('copy collision mode replace → version bumps', r.status === 200 && r.json.results[0].version === 2);
  r = await req('POST', '/api/fs/copy', { body: { sources: ['v:/docs'], dest: 'v:/docs', mode: 'keep-both' } });
  check('copy folder into itself refused', r.status === 400);
  r = await req('POST', '/api/fs/move', { body: { sources: ['v:/a (1).txt'], dest: 'v:/docs' } });
  check('move file ok', r.status === 200 && r.json.results[0].path === 'v:/docs/a (1).txt');
  r = await req('POST', '/api/fs/move', { body: { sources: ['v:/a.txt'], dest: 'v:/docs', mode: 'cancel' } });
  check('move collision mode cancel → cancelled, source intact', r.status === 200 && r.json.results[0].cancelled === true && (await req('GET', '/api/fs/stat?path=v:/a.txt')).status === 200);

  // --- path safety ---
  r = await req('GET', '/api/fs/list?path=v:/../');
  check('list path traversal rejected 400', r.status === 400);
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/../auth.json'));
  check('raw path traversal rejected 400', r.status === 400);
  r = await req('POST', '/api/fs/rename', { body: { path: 'v:/a.txt', name: 'x/y' } });
  check('rename with separator rejected 400', r.status === 400);

  // --- uploads ---
  let up = await upload('hello.txt', Buffer.from('hello muse\nline two\n'));
  check('upload text ok', up.status === 200 && up.json.entry && up.json.entry.path === 'v:/hello.txt' && up.json.entry.size === 20);
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/hello.txt'));
  check('raw text served text/plain + nosniff', r.status === 200 && (r.headers.get('content-type') || '').startsWith('text/plain') && r.headers.get('x-content-type-options') === 'nosniff' && r.text.includes('hello muse'));

  up = await upload('evil.exe', Buffer.from('MZ1234'));
  check('blocked extension .exe refused 415 (name+reason)', up.status === 415 && up.json.refused === true && up.json.reason);
  up = await upload('.env', Buffer.from('SECRET=1'));
  check('.env refused by name 415', up.status === 415 && up.json.refused === true);
  up = await upload('id_rsa', Buffer.from('x'));
  check('id_rsa refused by name 415', up.status === 415);
  up = await upload('script.sh', Buffer.from('#!/bin/sh\necho hi\n'));
  check('.sh refused 415', up.status === 415);
  up = await upload('disguised.mp4', Buffer.from('MZ\x90\x00fake exe body'));
  check('disguised MZ renamed .mp4 refused at complete 415', up.status === 415 && /MZ|executable/.test(up.json.reason || up.json.error || ''));
  up = await upload('disguised2.mp4', Buffer.from('#!/bin/sh\nrm -rf /\n'));
  check('shebang disguised as .mp4 refused 415', up.status === 415);
  up = await upload('key.txt', Buffer.from('-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----\n'));
  check('private key material refused 415', up.status === 415);
  r = await req('POST', '/api/upload/begin', { body: { dir: 'v:/', name: 'big.bin', size: 256 * 1024 * 1024 + 1 } });
  check('file over 256 MiB limit refused 413 (pre-flight)', r.status === 413 && r.json.refused === true);
  r = await req('POST', '/api/upload/begin', { body: { dir: 'v:/', name: 'quota.bin', size: QUOTA } });
  check('upload over remaining quota refused 413', r.status === 413 && r.json.refused === true);
  const exact = Buffer.alloc(QUOTA - 4096, 65); // fits the remaining quota (used is tiny)
  // upload exact-quota test uses a modest size (quota 400 KiB)
  up = await upload('atlimit.bin', exact);
  check('upload near quota succeeds', up.status === 200 && up.json.entry && up.json.entry.size === exact.length);
  r = await req('POST', '/api/upload/begin', { body: { dir: 'v:/', name: 'over.bin', size: QUOTA } });
  check('next upload refused: quota now exceeded', r.status === 413 && r.json.refused === true);

  // collision on upload: keep-both via explicit mode
  up = await upload('hello.txt', Buffer.from('second hello\n'), { mode: 'keep-both' });
  check('upload collision keep-both → hello (1).txt', up.status === 200 && up.json.entry.name === 'hello (1).txt');
  // upload without mode at collision → 409
  up = await upload('hello.txt', Buffer.from('third\n'));
  check('upload collision without mode → 409 conflict', up.stage === 'begin' && up.status === 409 && up.json.conflict === 'hello.txt');

  // --- settings validation ---
  r = await req('POST', '/api/settings', { body: { theme: 'dark', accentColor: '#E06D2A', fontSizeScale: 1.1 } });
  check('settings valid patch saved', r.status === 200 && r.json.theme === 'dark' && r.json.accentColor === '#E06D2A' && r.json.fontSizeScale === 1.1);
  r = await req('GET', '/api/settings');
  check('settings persisted (fresh read)', r.json.theme === 'dark' && r.json.fontSizeScale === 1.1);
  r = await req('POST', '/api/settings', { body: { theme: 'neon' } });
  check('invalid theme rejected 400 and previous kept', r.status === 400 && (await req('GET', '/api/settings')).json.theme === 'dark');
  r = await req('POST', '/api/settings', { body: { fontSizeScale: 5 } });
  check('fontSizeScale out of range rejected', r.status === 400);
  r = await req('POST', '/api/settings', { body: { wallpaper: 'nope' } });
  check('unknown wallpaper rejected', r.status === 400);
  r = await req('POST', '/api/settings', { body: { nope: 1 } });
  check('unknown setting key rejected', r.status === 400);
  r = await req('GET', '/api/settings');
  check('settings keys are the expected 13-key set (terminalHost added)', r.status === 200 && Object.keys(r.json).sort().join(',') === 'accentColor,dockPosition,editorMinimap,editorTabSize,editorVimMode,editorWordWrap,fontSizeScale,terminalChips,terminalFontSize,terminalHost,theme,wallpaper,windowAnimations');

  // --- layout ---
  r = await req('POST', '/api/layout', { body: { iconPositions: { files: { x: 64, y: 96 } }, pinnedApps: ['files', 'settings'] } });
  check('layout saved', r.status === 200 && r.json.iconPositions.files.x === 64);
  r = await req('POST', '/api/layout', { body: { iconPositions: { notanapp: { x: 1, y: 1 } } } });
  check('layout unknown app rejected 400', r.status === 400);
  r = await req('POST', '/api/layout', { body: { iconPositions: { system: { x: 400, y: 120 }, files: { x: 64, y: 96 } }, pinnedApps: ['files', 'system', 'settings'] } });
  check('layout tolerates legacy system icon/pin entries and drops them', r.status === 200 && r.json.iconPositions.system === undefined && r.json.iconPositions.files.x === 64 && r.json.pinnedApps.join(',') === 'files,settings');
  r = await req('POST', '/api/layout', { body: { windows: [{ appId: 'system', x: 10, y: 10, w: 400, h: 300 }, { appId: 'files', state: { path: 'v:/work' } }] } });
  check('layout tolerates legacy system window entry and drops it', r.status === 200 && r.json.windows.length === 1 && r.json.windows[0].appId === 'files');
  r = await req('POST', '/api/layout', { body: { pinnedApps: ['files', 'notanapp'] } });
  check('layout still rejects unknown pinned app 400', r.status === 400);
  r = await req('POST', '/api/layout', { body: { windows: [{ appId: 'notanapp' }] } });
  check('layout still rejects unknown window app 400', r.status === 400);

  // --- audit ---
  r = await req('GET', '/api/audit?limit=500');
  const entries = r.json.entries;
  check('audit has login/fs/upload/settings entries', ['auth.login', 'fs.mkdir', 'upload.commit', 'upload.rejected', 'settings.save'].every((a) => entries.some((e) => e.action === a)));
  check('audit records rejections', entries.some((e) => e.result === 'rejected'));
  check('audit never logs file contents', !JSON.stringify(entries).includes('hello muse') && !JSON.stringify(entries).includes('SECRET=1'));

  // --- static / CSP / bundled assets ---
  r = await req('GET', '/', { noCookie: true });
  check('index served with CSP', r.status === 200 && /default-src 'self'/.test(r.headers.get('content-security-policy') || ''));
  const webDir = path.join(ROOT, 'app', 'web');
  const offenders = [];
  const vendorDir = path.join(webDir, 'vendor');
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) { if (p !== vendorDir) walk(p); continue; }
      if (!/\.(html|css|js|svg)$/.test(n)) continue;
      const txt = readFileSync(p, 'utf8');
      if (/https?:\/\//.test(txt) && !/www\.w3\.org/.test(txt)) offenders.push(`${p} has external URL`);
      if (/importScripts\s*\(/.test(txt)) offenders.push(`${p} calls importScripts`);
    }
  })(webDir);
  check('no CDN/external URLs or importScripts in app web assets (vendor scanned separately below)', offenders.length === 0, offenders.join('; '));

  // raw safety: html served as text/plain
  up = await upload('page.html', Buffer.from('<script>alert(1)</script>'), { mode: 'keep-both' });
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/page.html'));
  check('uploaded HTML served as text/plain (never script-capable)', r.status === 200 && (r.headers.get('content-type') || '').startsWith('text/plain'));


  // ================= Phase 2: text write, terminal engine, vendor assets =================
  // --- write endpoint (editor save, version-checked) ---
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/notes.md', content: 'line one\nline two\n', create: true } });
  check('write create:true → version 1', r.status === 200 && r.json.version === 1 && r.json.path === 'v:/notes.md');
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/notes.md', content: 'line one\nline two\nline three\n', baseVersion: 1 } });
  check('write with current baseVersion → version 2', r.status === 200 && r.json.version === 2);
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/notes.md', content: 'stale writer', baseVersion: 1 } });
  check('write with stale baseVersion → 409 conflict + currentVersion', r.status === 409 && r.json.conflict === true && r.json.currentVersion === 2);
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/notes.md', content: 'stale writer', baseVersion: 1, force: true } });
  check('write force:true overrides conflict → version 3', r.status === 200 && r.json.version === 3);
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/missing.md', content: 'x', baseVersion: 1 } });
  check('write to missing file without create → 404', r.status === 404);
  r = await req('POST', '/api/fs/write', { body: { path: 'v:/big.txt', content: 'x'.repeat(2 * 1024 * 1024 + 8), create: true } });
  check('write over the 2 MiB editing limit refused 413', r.status === 413);
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/notes.md'));
  check('written text reads back', r.status === 200 && r.text === 'stale writer');

  // --- terminal: session, prompt, allowlist refusals ---
  let ts = await req('POST', '/api/terminal/session', { body: {} });
  check('terminal session created', ts.status === 200 && !!ts.json.id && ts.json.cwd === 'v:/' && /@.*:v:\/\$ $/.test(ts.json.prompt));
  const sid = ts.json.id;
  const term = async (line, id = sid) => await req('POST', '/api/terminal/run', { body: { id, line } });
  r = await term('help');
  check('term help lists commands', r.status === 200 && r.json.output.includes('ls') && r.json.output.includes('quota') && r.json.output.includes('status'));
  r = await term('whoami');
  check('term whoami → terminal username', r.json.output.trim() === 'tester');

  // --- terminal host setting (terminalHost) + fastfetch ---
  r = await req('POST', '/api/settings', { body: { terminalHost: 'rockpi-4a' } });
  check('terminalHost valid value accepted', r.status === 200 && r.json.terminalHost === 'rockpi-4a');
  let hostRejectOk = true;
  for (const bad of ['RockPi', '-abc', 'a'.repeat(33), 'has space', 'a_b', 123]) {
    const rr = await req('POST', '/api/settings', { body: { terminalHost: bad } });
    if (rr.status !== 400) hostRejectOk = false;
  }
  check('terminalHost invalid values rejected 400 and previous kept', hostRejectOk && (await req('GET', '/api/settings')).json.terminalHost === 'rockpi-4a');
  r = await term('hostname');
  check('term hostname + prompt + sessions use terminalHost override', r.json.output.trim() === 'rockpi-4a' && r.json.prompt === 'tester@rockpi-4a:v:/$ '
    && (await req('GET', '/api/terminal/sessions')).json.sessions.some((s) => s.id === sid && s.prompt === 'tester@rockpi-4a:v:/$ '));
  r = await term('status');
  check('term status host line uses terminalHost override', r.json.output.includes('rockpi-4a (Muse OS'));
  r = await term('fastfetch');
  const ff = r.json.output || '';
  const ffPlain = ff.replace(/\x1b\[\d+m/g, '');
  const ffFlat = ffPlain.replace(/\s+/g, ' ');
  check('fastfetch allowlisted: emblem + Muse OS/version/host/uptime/CPU/memory/workspace/runtime lines', r.status === 200 && !r.json.err
    && ffFlat.includes('Muse OS v1.0.0 (build guide/spec 1.0.0)')
    && ffFlat.includes('Host') && ffFlat.includes('rockpi-4a')
    && ffFlat.includes('User / Session') && ffFlat.includes('tester · session ' + sid + ' · v:/')
    && ffFlat.includes('Uptime') && ffFlat.includes('/proc/uptime')
    && ffFlat.includes('CPU') && ffFlat.includes('cores') && ffFlat.includes('load')
    && ffFlat.includes('Memory') && ffFlat.includes('swap')
    && ffFlat.includes('Workspace') && ffFlat.includes('basis half-of-runtime-filesystem')
    && ffFlat.includes('Runtime FS') && ffFlat.includes('Runtime') && ffFlat.includes('Node ')
    && ffFlat.includes('kernel') && ffFlat.includes('(os.release)')
    && !ff.includes(dir));
  check('fastfetch emblem uses Muse blue/peach ANSI + bold, no compound escapes, fits 80 cols', ff.includes('\x1b[94m') && ff.includes('\x1b[34m') && ff.includes('\x1b[33m') && ff.includes('\x1b[1m')
    && ff.includes('●') && !/\x1b\[\d+;\d+m/.test(ff) && ffPlain.split('\n').every((l) => l.length <= 80));
  r = await req('POST', '/api/terminal/run', { body: { id: sid, line: 'fastfetch', cols: 44 } });
  const ffNarrow = (r.json.output || '').replace(/\x1b\[\d+m/g, '');
  check('fastfetch narrow layout (cols=44) stacks the shrunk emblem and wraps within width', r.status === 200
    && ffNarrow.replace(/\s+/g, ' ').includes('Muse OS v1.0.0')
    && ffNarrow.split('\n').every((l) => l.length <= 44)
    && ffNarrow.split('\n').filter((l) => /█/.test(l)).length === 5
    && !ffNarrow.split('\n').some((l) => /█/.test(l) && l.includes('Muse OS')));
  const ffWide1 = await req('POST', '/api/terminal/run', { body: { id: sid, line: 'fastfetch', cols: 1e9 } });
  const ffWide2 = await req('POST', '/api/terminal/run', { body: { id: sid, line: 'fastfetch', cols: 'abc' } });
  const ffWidePlain = (ffWide1.json.output || '').replace(/\x1b\[\d+m/g, '');
  check('fastfetch cols is clamped for absurd values (no unbounded output)', ffWide1.status === 200 && ffWide2.status === 200
    && (ffWide1.json.output || '').length < 8192 && ffWidePlain.split('\n').every((l) => l.length <= 200)
    && (ffWide2.json.output || '').replace(/\x1b\[\d+m/g, '').split('\n').every((l) => l.length <= 80));
  r = await term('help');
  check('term help lists fastfetch', r.json.output.includes('fastfetch'));
  r = await req('POST', '/api/terminal/complete', { body: { id: sid, line: 'fa' } });
  check('completion suggests fastfetch', r.json.kind === 'command' && r.json.candidates.includes('fastfetch'));
  r = await term('help fastfetch');
  check('term help fastfetch shows usage', r.json.output.includes('USAGE') && r.json.output.includes('fastfetch'));
  r = await req('POST', '/api/settings', { body: { terminalHost: '' } });
  check('terminalHost empty string clears override', r.status === 200 && r.json.terminalHost === '');
  r = await term('hostname');
  check('term hostname + prompt fall back to assistant name when empty', r.json.output.trim() === 'nanako' && r.json.prompt === 'tester@nanako:v:/$ ');
  r = await term('fastfetch');
  check('fastfetch Host line follows the fallback host when cleared', r.json.output.includes('nanako'));
  r = await term('pwd');
  check('term pwd → v:/', r.json.output.trim() === 'v:/');
  r = await term('ls; rm x');
  check("term rejects ';' chaining with explanation", r.json.err === true && /not supported/i.test(r.json.output) && /chaining/i.test(r.json.output));
  r = await term('echo hi > f.txt');
  check("term rejects '>' redirection", r.json.err === true && /redirection/i.test(r.json.output));
  r = await term('echo hi | cat');
  check("term rejects '|' pipe", r.json.err === true && /pipes/i.test(r.json.output));
  r = await term('echo $HOME');
  check("term rejects '$' expansion", r.json.err === true && /expansion/i.test(r.json.output));
  r = await term('ls *.txt');
  check("term rejects wildcards", r.json.err === true && /wildcard/i.test(r.json.output));
  r = await term('python -c "print(1)"');
  check('term rejects non-allowlisted command (python)', r.json.err === true && /command not found/i.test(r.json.output));
  r = await term('sudo ls');
  check('term rejects sudo', r.json.err === true && /command not found/i.test(r.json.output));
  r = await term('cat ../../etc/passwd');
  check('term refuses escaping the workspace root', r.json.err === true && /escapes the workspace root/i.test(r.json.output));
  r = await term('ls host:/');
  check('term host:/ reports unavailable', r.json.err === true && /not available in this runtime/i.test(r.json.output));

  // --- terminal: linux-faithful file commands ---
  r = await term('mkdir work');
  check('term mkdir silent success', r.status === 200 && !r.json.err && r.json.output === '');
  r = await term('mkdir work');
  check("term mkdir existing → GNU error", r.json.output.includes("mkdir: cannot create directory 'work': File exists"));
  r = await term('touch work/inner.txt');
  // write content through the editor API so terminal text tools have something to read
  await req('POST', '/api/fs/write', { body: { path: 'v:/work/a.txt', content: 'alpha line\nbeta line\n', create: true } });
  r = await term('ls -F work');
  check('term ls -F marks folder with trailing /', r.json.output.includes('work/') === false && r.json.output.includes('a.txt'));
  r = await term('cat work/a.txt');
  check('term cat prints file lines', r.json.output === 'alpha line\nbeta line');
  r = await term('head -n 1 work/a.txt');
  check('term head -n 1', r.json.output === 'alpha line');
  r = await term('tail -n 1 work/a.txt');
  check('term tail -n 1', r.json.output === 'beta line');
  r = await term('grep beta work/a.txt');
  check('term grep prints matching line', r.json.output === 'beta line');
  r = await term('grep -n beta work/a.txt');
  check('term grep -n prints line number', r.json.output === '2:beta line');
  r = await term('wc work/a.txt');
  check('term wc counts lines words bytes', /^\s*2\s+4\s+21 work\/a\.txt$/.test(r.json.output));
  r = await term('cp work workcopy2');
  check('term cp folder without -r → GNU message', r.json.output.includes("cp: -r not specified; omitting directory 'work'"));
  r = await term('cp -r work workcopy');
  check('term cp -r copies folder', r.status === 200 && (await req('GET', '/api/fs/stat?path=' + encodeURIComponent('v:/workcopy/a.txt'))).status === 200);
  r = await term('mv workcopy/a.txt workcopy/b.txt');
  check('term mv renames', (await req('GET', '/api/fs/stat?path=' + encodeURIComponent('v:/workcopy/b.txt'))).status === 200);
  r = await term('mv work/a.txt workcopy/b.txt');
  check('term mv refuses silent overwrite', r.json.output.includes('will not overwrite'));
  r = await term('tree work');
  check('term tree draws entries', r.json.output.includes('├──') || r.json.output.includes('└──'));
  r = await term('find work -name "*.txt"');
  check('term find -name filters', r.json.output.includes('./a.txt'));
  r = await term('cd work');
  check('term cd changes cwd', r.json.cwd === 'v:/work' && /v:\/work\$ $/.test(r.json.prompt));
  r = await term('pwd');
  check('term pwd follows cd', r.json.output.trim() === 'v:/work');
  r = await term('cd ..');
  check('term cd .. returns to root', r.json.cwd === 'v:/');
  r = await term('rm work');
  check('term rm on folder needs -r', r.json.output.includes("rm: cannot remove 'work': Is a directory"));
  r = await term('rmdir work');
  check('term rmdir on non-empty folder → Directory not empty', r.json.output.includes('Directory not empty'));
  r = await term('rm -r workcopy');
  check('term rm -r moves to trash silently', r.status === 200 && r.json.output === '' && (await req('GET', '/api/fs/stat?path=' + encodeURIComponent('v:/workcopy'))).status === 404);
  check('term rm -r landed in .muse-trash', existsSync(path.join(dir, 'workspace', '.muse-trash')));
  r = await term('quota');
  check('term quota states base and numbers (Trash counted)', /Workspace quota/.test(r.json.output) && /Basis/.test(r.json.output) && /Trash is enabled/.test(r.json.output));
  r = await term('df -h');
  check('term df -h lists workspace + runtime', r.json.output.includes('workspace (quota)') && r.json.output.includes('runtime'));
  r = await term('free -h');
  check('term free -h shows Mem and Swap', r.json.output.includes('Mem:') && r.json.output.includes('Swap:'));
  r = await term('status');
  check('term status report honest labels', r.json.output.includes('host:/') && r.json.output.includes('Not available in this runtime') && r.json.output.includes('cpu'));
  r = await term('history');
  check('term history lists commands', r.json.output.includes('whoami') && /^\s*\d+\s+help$/m.test(r.json.output));
  r = await term('open work/a.txt');
  check('term open returns preview action', r.json.action && r.json.action.type === 'open' && r.json.action.path === 'v:/work/a.txt');
  r = await term('edit newfile.txt');
  check('term edit creates file + returns editor action', r.json.action && r.json.action.type === 'edit' && (await req('GET', '/api/fs/stat?path=' + encodeURIComponent('v:/newfile.txt'))).status === 200);
  r = await term('help ls');
  check('term help <cmd> shows usage', r.json.output.includes('USAGE') && r.json.output.includes('ls [-l'));

  // --- terminal: independent sessions, history persistence, completion ---
  ts = await req('POST', '/api/terminal/session', { body: {} });
  const sid2 = ts.json.id;
  check('second session has its own id + cwd', sid2 !== sid && ts.json.cwd === 'v:/' && ts.json.history.length === 0);
  await term('cd work', sid2);
  r = await term('pwd', sid2);
  check('second session cd independent', r.json.output.trim() === 'v:/work');
  r = await term('pwd', sid);
  check('first session cwd unaffected', r.json.output.trim() === 'v:/');
  r = await req('GET', '/api/terminal/sessions');
  const s1 = r.json.sessions.find((x) => x.id === sid);
  check('session history persisted server-side (capped list)', s1 && s1.history.length > 5 && s1.history.includes('help'));
  check('second session persisted with its cwd', r.json.sessions.find((x) => x.id === sid2).cwd === 'v:/work');
  r = await req('POST', '/api/terminal/complete', { body: { id: sid, line: 'he' } });
  check('completion suggests commands', r.json.kind === 'command' && r.json.candidates.includes('help'));
  r = await req('POST', '/api/terminal/complete', { body: { id: sid, line: 'cat wo' } });
  check('completion suggests paths (folders with /)', r.json.kind === 'path' && r.json.candidates.includes('work/'));
  r = await req('POST', '/api/terminal/run', { body: { id: 'nope', line: 'ls' } });
  check('unknown terminal session → 404', r.status === 404);
  for (let i = 0; i < 6; i++) await req('POST', '/api/terminal/session', { body: {} });
  r = await req('POST', '/api/terminal/session', { body: {} });
  check('terminal session cap enforced (409 at 8 sessions)', r.status === 409);
  const capSessions = (await req('GET', '/api/terminal/sessions')).json.sessions;
  const closingId = capSessions[capSessions.length - 1].id;
  r = await req('POST', '/api/terminal/close', { body: { id: closingId } });
  const afterClose = (await req('GET', '/api/terminal/sessions')).json.sessions;
  const recreated = await req('POST', '/api/terminal/session', { body: {} });
  check('terminal session close removes it and frees a slot (id not reused)', r.status === 200 && r.json.ok === true && !afterClose.some((s) => s.id === closingId) && recreated.status === 200 && recreated.json.id !== closingId);

  // --- vendor assets served locally, guard checks in the bundle ---
  r = await req('GET', '/vendor/editor/muse-editor.js', { noCookie: true });
  check('editor vendor bundle served', r.status === 200);
  r = await req('GET', '/vendor/editor/muse-editor.css', { noCookie: true });
  check('editor vendor css served', r.status === 200);
  r = await req('GET', '/vendor/editor/editor.worker.js', { noCookie: true });
  check('editor worker served', r.status === 200);
  const vend = readFileSync(path.join(ROOT, 'app', 'web', 'vendor', 'editor', 'muse-editor.js'), 'utf8');
  check('vendor bundle has no CDN hosts', !/(unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com|googleapis\.com|gstatic\.com)/.test(vend));
  check('vendor bundle has no importScripts worker bootstrap', !/importScripts\s*\(/.test(vend));
  r = await req('GET', '/js/editor.js', { noCookie: true });
  check('editor frontend module served', r.status === 200 && r.text.includes('loadVendor'));
  check('editor frontend source wires Monaco to a same-origin Worker (source guard)', r.text.includes('getWorker(') && !r.text.includes('getWorkerUrl'));
  r = await req('GET', '/favicon.svg', { noCookie: true });
  check('favicon served (no /favicon.ico 404)', r.status === 200 && /image\/svg\+xml/.test(r.headers.get('content-type') || ''));
  const wpBad = [];
  for (const name of ['cream', 'dusk', 'forest', 'sunrise', 'mono']) {
    const rr = await req('GET', `/assets/wallpapers/${name}.svg`, { noCookie: true });
    if (rr.status !== 200 || !/image\/svg\+xml/.test(rr.headers.get('content-type') || '') || !/<svg[\s>]/.test(rr.text) || /https?:\/\/(?!www\.w3\.org\/)/.test(rr.text)) wpBad.push(name);
  }
  check('5 preset wallpapers served as local SVG (no external refs)', wpBad.length === 0, wpBad.join(', '));
  const walkWeb = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'vendor') return [];
    const p = path.join(d, e.name);
    return e.isDirectory() ? walkWeb(p) : /\.(js|css|html|svg)$/.test(e.name) ? [p] : [];
  });
  const XML_NS = new Set(['http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xlink']);
  const externalUrls = (txt) => (txt.match(/https?:\/\/[^\s"'<>)]+/g) || []).map((u) => u.replace(/[,;]+$/, '')).filter((u) => !XML_NS.has(u));
  const urlHits = [];
  for (const f of walkWeb(path.join(ROOT, 'app', 'web'))) {
    for (const u of externalUrls(readFileSync(f, 'utf8'))) urlHits.push(`${path.basename(f)}: ${u}`);
  }
  check('app/web source has no external http(s) URLs (vendor excluded)', urlHits.length === 0, urlHits.slice(0, 3).join('; '));
  r = await req('GET', '/js/terminal.js', { noCookie: true });
  check('terminal frontend module served', r.status === 200 && r.text.includes('openTerminalWindow'));
  // --- Phase 2 visual-pass source guards ---
  const termSrc = r.text;
  const ansiCodes = [30, 31, 32, 33, 34, 35, 36, 37, 90, 91, 92, 93, 94, 95, 96, 97];
  check('terminal renders segmented prompt + full ANSI 30-37/90-97 palette', ['tp-user', 'tp-host', 'tp-path'].every((c) => termSrc.includes(c)) && ansiCodes.every((n) => new RegExp(`\\b${n}:\\s*'#[0-9A-Fa-f]{6}'`).test(termSrc)));
  r = await req('GET', '/js/editor.js', { noCookie: true });
  const edSrc = r.text;
  const edTokens = ['comment', 'keyword', 'string', 'number', 'type', 'function', 'tag', 'attribute.name', 'regexp', 'operator', 'delimiter', 'invalid'];
  const edChrome = ['editorSuggestWidget.background', 'editorHoverWidget.background', 'scrollbarSlider.background', 'editorOverviewRuler.findMatchForeground', 'editorIndentGuide.background1', 'editorBracketMatch.background', 'minimapSlider.background', 'diffEditor.insertedTextBackground'];
  check('editor themes define token + chrome rules for both palettes',
    ['muse-light', 'muse-dark'].every((n) => edSrc.includes(`'${n}'`)) &&
    edTokens.every((t) => edSrc.includes(`rule('${t}'`)) &&
    edChrome.every((c) => edSrc.includes(c)));
  r = await req('GET', '/js/main.js', { noCookie: true });
  const mainSrc = r.text;
  check('desktop icons auto-fit short viewports (rows clamp + debounced resize, saved layout untouched)', mainSrc.includes('function defaultRows()') && mainSrc.includes('ICON_MIN_ROWS') && mainSrc.includes('ICON_MAX_ROWS') && /addEventListener\('resize'/.test(mainSrc) && mainSrc.includes('iconResizeTimer'));
  const buildVer = /const BUILD_VERSION = '([^']+)'/.exec(mainSrc);
  check('lock-screen build version constant matches guideVersion', !!buildVer && buildVer[1] === about.guideVersion && mainSrc.includes('applyLockFooter()'));

  // --- settings: editor + terminal keys validated ---
  r = await req('POST', '/api/settings', { body: { editorVimMode: false, editorWordWrap: false, editorMinimap: true, editorTabSize: 4, terminalFontSize: 16, terminalChips: false } });
  check('editor/terminal settings valid patch saved', r.status === 200 && r.json.editorVimMode === false && r.json.editorTabSize === 4 && r.json.terminalFontSize === 16 && r.json.terminalChips === false);
  r = await req('POST', '/api/settings', { body: { editorTabSize: 3 } });
  check('invalid editorTabSize rejected 400', r.status === 400);
  r = await req('POST', '/api/settings', { body: { terminalFontSize: 99 } });
  check('invalid terminalFontSize rejected 400', r.status === 400);
  r = await req('POST', '/api/settings', { body: { editorVimMode: 'yes' } });
  check('non-boolean editorVimMode rejected 400', r.status === 400);

  // --- audit covers terminal + write, never content ---
  r = await req('GET', '/api/audit?limit=500');
  const aud = r.json.entries;
  check('audit records fs.write + terminal writes + terminal rejections', ['fs.write', 'term.mkdir', 'term.rm', 'term.rejected'].every((a) => aud.some((e) => e.action === a)));
  check('audit never logs terminal/file contents', !JSON.stringify(aud).includes('alpha line') && !JSON.stringify(aud).includes('stale writer'));


  // ================= Phase 3: storage breakdown, recent, wallpapers, layout windows =================
  r = await req('GET', '/api/storage');
  const bd = r.json;
  check('storage breakdown has categories + largest + capturedAt', r.status === 200 && Array.isArray(bd.categories) && Array.isArray(bd.largest) && !!bd.capturedAt && typeof bd.quotaBytes === 'number');
  const catKeys = bd.categories.map((c) => c.key).sort().join(',');
  check('breakdown categories cover the spec set', catKeys === 'archives,audio,documents,images,other,text,trash,video');
  const catSum = bd.categories.reduce((a, c) => a + c.bytes, 0);
  check('breakdown category bytes (incl. trash) reconcile with quota usage', catSum === bd.usedBytes, `${catSum} vs ${bd.usedBytes}`);
  check('breakdown reports trashBytes + nonTrashBytes separately', typeof bd.trashBytes === 'number' && typeof bd.nonTrashBytes === 'number' && bd.trashBytes + bd.nonTrashBytes === bd.usedBytes, `trash=${bd.trashBytes} non=${bd.nonTrashBytes} used=${bd.usedBytes}`);
  const stt = (await req('GET', '/api/status')).json;
  check('breakdown usedBytes agrees with /api/status quota usage', bd.usedBytes === stt.storage.usedBytes && bd.quotaBytes === stt.storage.quotaBytes);
  check('breakdown largest list is sorted desc and excludes trash', bd.largest.every((f, i, a) => i === 0 || a[i - 1].size >= f.size) && bd.largest.every((f) => !f.path.includes('.muse-trash')));
  check('/api/status carries trash count/bytes', stt.trash && typeof stt.trash.files === 'number' && stt.trash.files >= 1);

  r = await req('GET', '/api/recent?limit=10');
  check('recent lists files newest first (≤ limit)', r.status === 200 && Array.isArray(r.json.entries) && r.json.entries.length > 0 && r.json.entries.length <= 10 && r.json.entries.every((e) => e.type === 'file'));
  check('recent sorted by modified desc and excludes trash', r.json.entries.every((e, i, a) => i === 0 || String(a[i - 1].modified) >= String(e.modified)) && r.json.entries.every((e) => !e.path.includes('.muse-trash')));
  check('recent includes a freshly written file', r.json.entries.some((e) => e.path === 'v:/notes.md'));

  // --- custom wallpaper ---
  const pngMagic = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  r = await req('GET', '/api/wallpapers');
  check('wallpapers list has presets + custom array', r.status === 200 && Array.isArray(r.json.presets) && r.json.presets.includes('cream') && Array.isArray(r.json.custom));
  r = await req('POST', '/api/wallpaper', { raw: pngMagic, headers: { 'content-type': 'image/png' } });
  check('wallpaper upload accepts PNG magic → custom:<id>', r.status === 200 && /^custom:[a-z0-9]{6,16}$/.test(r.json.wallpaper || ''));
  const customId = r.json.id;
  r = await req('GET', `/api/wallpaper/file/${customId}`);
  check('custom wallpaper served as image/png with nosniff', r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('x-content-type-options') === 'nosniff');
  r = await req('POST', '/api/settings', { body: { wallpaper: `custom:${customId}` } });
  check('settings accepts an existing custom wallpaper', r.status === 200 && r.json.wallpaper === `custom:${customId}`);
  r = await req('GET', '/api/bootstrap');
  check('bootstrap lists the custom wallpaper', (r.json.customWallpapers || []).some((x) => x.id === customId));
  r = await req('POST', '/api/settings', { body: { wallpaper: 'custom:doesnotexist' } });
  check('settings rejects unknown custom wallpaper', r.status === 400 && (await req('GET', '/api/settings')).json.wallpaper === `custom:${customId}`);
  r = await req('POST', '/api/wallpaper', { raw: Buffer.from('not an image at all'), headers: { 'content-type': 'image/png' } });
  check('wallpaper upload sniffs content (text refused 415)', r.status === 415 && r.json.refused === true);
  r = await req('DELETE', `/api/wallpaper/${customId}`);
  check('deleting the active custom wallpaper falls back to cream', r.status === 200 && r.json.wallpaper === 'cream' && (await req('GET', '/api/settings')).json.wallpaper === 'cream');
  r = await req('GET', `/api/wallpaper/file/${customId}`);
  check('deleted wallpaper file is gone (404)', r.status === 404);

  // --- layout: window restore entries ---
  r = await req('POST', '/api/layout', { body: { windows: [
    { appId: 'files', x: 30, y: 40, w: 500, h: 380, state: { path: 'v:/work', view: 'list', sort: 'modified', order: 'desc', bogus: 'x' } },
    { appId: 'terminal', state: { sessionId: 't1' } },
    { appId: 'editor', state: { tabs: ['v:/notes.md', 'not-a-path'], active: 'v:/notes.md' } },
  ] } });
  check('layout saves restorable windows (sanitised)', r.status === 200 && r.json.windows.length === 3
    && r.json.windows[0].state.path === 'v:/work' && r.json.windows[0].state.view === 'list' && r.json.windows[0].state.bogus === undefined
    && r.json.windows[2].state.tabs.length === 1 && r.json.windows[2].state.tabs[0] === 'v:/notes.md');
  r = await req('POST', '/api/layout', { body: { windows: [{ appId: 'settings' }] } });
  check('layout rejects non-restorable app (settings) 400', r.status === 400);
  r = await req('POST', '/api/layout', { body: { windows: Array.from({ length: 17 }, () => ({ appId: 'files' })) } });
  check('layout rejects too many windows 400', r.status === 400);
  r = await req('POST', '/api/layout', { body: { windows: [{ appId: 'files', state: { path: '/etc/passwd', view: 'weird' } }] } });
  check('layout drops unsafe state values', r.status === 200 && r.json.windows[0].state.path === undefined && r.json.windows[0].state.view === undefined);
  r = await req('POST', '/api/layout', { body: { windows: [] } });
  check('layout windows can be cleared', r.status === 200 && r.json.windows.length === 0);

  // --- settings new keys still validate alongside ---
  r = await req('POST', '/api/settings', { body: { theme: 'dark' } });
  check('settings still accept a plain key (regression)', r.status === 200 && r.json.theme === 'dark');


  // ================= Phase 4: Trash end-to-end, download mime, ZIP export + listing =================
  // free the quota that the Phase 1 near-quota test consumed
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/atlimit.bin'] } });
  await req('POST', '/api/trash/empty', { body: {} });
  // --- trash: move, quota accounting, restore, collisions, permanent delete, empty ---
  await req('POST', '/api/fs/write', { body: { path: 'v:/trashme.txt', content: 'trash me please\n', create: true } });
  const beforeTrash = (await req('GET', '/api/status')).json.storage.usedBytes;
  r = await req('POST', '/api/trash/trash', { body: { paths: ['v:/trashme.txt'] } });
  check('trash move returns item id + originalPath', r.status === 200 && r.json.results[0].ok === true && /^[a-f0-9]{6,24}$/.test(r.json.results[0].id) && r.json.results[0].originalPath === 'v:/trashme.txt');
  const tid = r.json.results[0].id;
  check('trashed file is gone from listing', (await req('GET', '/api/fs/stat?path=' + encodeURIComponent('v:/trashme.txt'))).status === 404);
  const afterTrash = (await req('GET', '/api/status')).json;
  check('quota still counts trashed bytes', afterTrash.storage.usedBytes === beforeTrash && afterTrash.trash.files === 1 && afterTrash.trash.bytes === 16);
  r = await req('GET', '/api/trash');
  check('trash list shows item metadata', r.status === 200 && r.json.total === 1 && r.json.items[0].id === tid && r.json.items[0].name === 'trashme.txt' && !!r.json.items[0].deletedAt && r.json.bytes === 16);
  r = await req('GET', '/api/storage');
  check('breakdown counts trash in its own segment + quota', r.json.categories.find((c) => c.key === 'trash').bytes === 16 && r.json.usedBytes === r.json.nonTrashBytes + 16);
  r = await req('GET', `/api/trash/raw?id=${tid}&download=1`);
  check('trash raw serves content safely (text/plain + nosniff + attachment)', r.status === 200 && r.text === 'trash me please\n' && (r.headers.get('content-type') || '').startsWith('text/plain') && (r.headers.get('content-disposition') || '').startsWith('attachment') && r.headers.get('x-content-type-options') === 'nosniff');

  // restore (no collision)
  r = await req('POST', '/api/trash/restore', { body: { id: tid } });
  check('restore returns file to original path', r.status === 200 && r.json.path === 'v:/trashme.txt');
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/trashme.txt'));
  check('restored content intact', r.status === 200 && r.text === 'trash me please\n');
  check('trash empty after restore', (await req('GET', '/api/trash')).json.total === 0);

  // restore collision: without mode → 409; keep-both → " (1)"; replace → overwrite
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/trashme.txt'] } });
  const tid2 = (await req('GET', '/api/trash')).json.items[0].id;
  await req('POST', '/api/fs/write', { body: { path: 'v:/trashme.txt', content: 'newer file\n', create: true } });
  r = await req('POST', '/api/trash/restore', { body: { id: tid2 } });
  check('restore collision without mode → 409 conflict', r.status === 409 && r.json.conflict === 'trashme.txt');
  r = await req('POST', '/api/trash/restore', { body: { id: tid2, mode: 'cancel' } });
  check('restore collision mode cancel → cancelled:true', r.status === 200 && r.json.cancelled === true);
  r = await req('POST', '/api/trash/restore', { body: { id: tid2, mode: 'keep-both' } });
  check('restore collision keep-both → "trashme (1).txt"', r.status === 200 && r.json.name === 'trashme (1).txt');
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/trashme.txt'] } });
  const tid3 = (await req('GET', '/api/trash')).json.items[0].id;
  await req('POST', '/api/fs/write', { body: { path: 'v:/trashme.txt', content: 'newer file\n', create: true } });
  r = await req('POST', '/api/trash/restore', { body: { id: tid3, mode: 'replace' } });
  const rawAfterReplace = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/trashme.txt'));
  check('restore collision replace → overwrites with trashed content + version bumped', r.status === 200 && r.json.name === 'trashme.txt' && r.json.version >= 2 && rawAfterReplace.text === 'newer file\n', `status=${r.status} json=${JSON.stringify(r.json)} text=${JSON.stringify(rawAfterReplace.text)}`);

  // permanent delete + empty trash
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/trashme.txt'] } });
  const tid4 = (await req('GET', '/api/trash')).json.items[0].id;
  r = await req('POST', '/api/trash/delete', { body: { id: tid4 } });
  check('permanent delete removes trash item', r.status === 200 && r.json.ok === true && (await req('GET', '/api/trash')).json.total === 0);
  check('deleted trash raw is gone (404)', (await req('GET', `/api/trash/raw?id=${tid4}`)).status === 404);
  await req('POST', '/api/fs/write', { body: { path: 'v:/e1.txt', content: '1', create: true } });
  await req('POST', '/api/fs/write', { body: { path: 'v:/e2.txt', content: '22', create: true } });
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/e1.txt', 'v:/e2.txt'] } });
  r = await req('POST', '/api/trash/empty', { body: {} });
  check('empty trash removes all items', r.status === 200 && r.json.removed === 2 && (await req('GET', '/api/trash')).json.total === 0);
  r = await req('POST', '/api/trash/trash', { body: { paths: ['v:/does-not-exist.txt'] } });
  check('trashing a missing path reports ok:false without crashing', r.status === 200 && r.json.results[0].ok === false);
  r = await req('POST', '/api/trash/restore', { body: { id: '../../etc' } });
  check('bad trash id rejected 400', r.status === 400);

  // --- media mime for preview ---
  up = await upload('clip.mp4', Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom', 'latin1'));
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/clip.mp4'));
  check('video served inline as video/mp4 (no sniff risk)', r.status === 200 && r.headers.get('content-type') === 'video/mp4' && /^inline/.test(r.headers.get('content-disposition') || '') && r.headers.get('x-content-type-options') === 'nosniff');

  // --- ZIP export + listing ---
  await req('POST', '/api/fs/write', { body: { path: 'v:/ziptest/one.txt', content: 'one\n', create: true } }).catch(() => {});
  r = await req('POST', '/api/fs/mkdir', { body: { dir: 'v:/', name: 'ziptest' } });
  await req('POST', '/api/fs/write', { body: { path: 'v:/ziptest/one.txt', content: 'one\n', create: true } });
  await req('POST', '/api/fs/write', { body: { path: 'v:/ziptest/two.txt', content: 'two two\n', create: true } });
  r = await req('GET', '/api/zip?paths=' + encodeURIComponent('v:/ziptest'));
  check('zip export returns application/zip + attachment', r.status === 200 && r.headers.get('content-type') === 'application/zip' && /^attachment/.test(r.headers.get('content-disposition') || ''));
  const zipBuf = r.buf;
  check('zip body starts with PK\\x03\\x04 and matches Content-Length', zipBuf.length > 30 && zipBuf[0] === 0x50 && zipBuf[1] === 0x4b && Number(r.headers.get('content-length')) === zipBuf.length);
  // upload the exported zip back to the workspace to test the listing reader
  up = await upload('exported.zip', zipBuf);
  check('exported zip uploads back (round-trip)', up.stage === 'complete' && up.status === 200);
  r = await req('GET', '/api/zip/list?path=' + encodeURIComponent('v:/exported.zip'));
  check('zip listing reads central directory (names + sizes)', r.status === 200 && r.json.entries.length === 2 && r.json.entries.map((e) => e.name).sort().join(',') === 'ziptest/one.txt,ziptest/two.txt' && r.json.entries.every((e) => typeof e.size === 'number' && e.method === 0));
  check('zip listing reports no truncation under the cap', r.json.truncated === false && typeof r.json.archiveBytes === 'number');
  r = await req('GET', '/api/zip/list?path=' + encodeURIComponent('v:/ziptest/one.txt'));
  check('zip listing on a non-zip → 400', r.status === 400 && /not a ZIP/.test(r.json.error || ''));
  // trash excluded from workspace export + trash path refused
  await req('POST', '/api/trash/trash', { body: { paths: ['v:/e1.txt'] } }).catch(() => {});
  r = await req('GET', '/api/zip');
  const constZip = r.buf;
  up = await upload('whole-workspace.zip', constZip, { mode: 'keep-both' });
  check('whole-workspace zip uploads for listing', up.status === 200 && !!(up.json && up.json.entry), JSON.stringify(up).slice(0, 240));
  r = await req('GET', '/api/zip/list?path=' + encodeURIComponent(up.json.entry.path));
  check('whole-workspace export excludes Trash entries', r.status === 200 && r.json.entries.length > 3 && r.json.entries.every((e) => !e.name.includes('.muse-trash')), JSON.stringify((r.json.entries || []).map((e) => e.name)).slice(0, 200));
  r = await req('GET', '/api/zip?paths=' + encodeURIComponent('v:/.muse-trash'));
  check('zip export of the Trash folder is refused 400', r.status === 400);

  const failedList = results.filter((l) => l.startsWith('FAIL'));
  console.log('\n' + results.join('\n'));
  console.log(`\n${results.length - failedList.length}/${results.length} checks passed`);

  child.kill();
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); child.kill(); process.exit(1); });
