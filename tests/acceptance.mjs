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
  const json = ct.includes('application/json') ? await res.json().catch(() => null) : null;
  const text = json ? '' : await res.text().catch(() => '');
  return { status: res.status, json, text, headers: res.headers };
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
  for (const p of ['/api/bootstrap', '/api/status', '/api/fs/list?path=v:/', '/api/settings', '/api/audit', '/api/layout']) {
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
  check('workspace starts empty', r.status === 200 && (await req('GET', '/api/fs/list?path=v:/')).json.entries.length === 0);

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

  // --- layout ---
  r = await req('POST', '/api/layout', { body: { iconPositions: { files: { x: 64, y: 96 } }, pinnedApps: ['files', 'settings'] } });
  check('layout saved', r.status === 200 && r.json.iconPositions.files.x === 64);
  r = await req('POST', '/api/layout', { body: { iconPositions: { notanapp: { x: 1, y: 1 } } } });
  check('layout unknown app rejected 400', r.status === 400);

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
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(html|css|js|svg)$/.test(n)) {
        const txt = readFileSync(p, 'utf8');
        if (/https?:\/\//.test(txt) && !/www\.w3\.org/.test(txt)) offenders.push(`${p} has external URL`);
        if (/importScripts/.test(txt)) offenders.push(`${p} has importScripts`);
      }
    }
  })(webDir);
  check('no CDN/external URLs or importScripts in web assets', offenders.length === 0, offenders.join('; '));

  // raw safety: html served as text/plain
  up = await upload('page.html', Buffer.from('<script>alert(1)</script>'), { mode: 'keep-both' });
  r = await req('GET', '/api/fs/raw?path=' + encodeURIComponent('v:/page.html'));
  check('uploaded HTML served as text/plain (never script-capable)', r.status === 200 && (r.headers.get('content-type') || '').startsWith('text/plain'));

  const failedList = results.filter((l) => l.startsWith('FAIL'));
  console.log('\n' + results.join('\n'));
  console.log(`\n${results.length - failedList.length}/${results.length} checks passed`);

  child.kill();
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); child.kill(); process.exit(1); });
