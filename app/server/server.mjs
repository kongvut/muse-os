// Muse OS server: HTTP, owner gate, declared actions, static frontend.
// Run: node app/server/server.mjs   (uses DATA_DIR/config.json for port/host)
import http from 'node:http';
import path from 'node:path';
import { promises as fs, createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, ensureConfig, getConfig, publicConfig } from './config.mjs';
import { buildAbout } from './about.mjs';
import { audit, readAudit } from './audit.mjs';
import { attemptLogin, clearCookie, cookieName, ensureAuth, loginCookie, logout, sessionForToken } from './auth.mjs';
import * as store from './store.mjs';
import { abortUpload, beginUpload, completeUpload, initUploads, sweepExpired, writeChunk } from './uploads.mjs';
import { currentSettings, loadSettings, saveSettings, validatePatch, WALLPAPERS } from './settings.mjs';
import { status } from './status.mjs';
import { currentLayout, loadLayout, saveLayout, validateLayoutPatch } from './layout.mjs';
import { HttpError, json, jsonError, parseCookies, readBody, readJson, send } from './util.mjs';
import { closeSession, completeTerminal, createSession, listSessions, loadTerminal, promptFor, runTerminal } from './terminal.mjs';
import { addCustom, findCustom, initWallpapers, listCustom, removeCustom } from './wallpapers.mjs';
import { collectEntries, listZip, prepareZip, streamZip } from './zip.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(HERE, '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

const IMG_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon' };
const MEDIA_TYPES = {
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/x-m4v', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg',
};
const TEXT_TYPES = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'html', 'htm', 'xml', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'sql', 'sh', 'bash', 'zsh', 'env', 'svg', 'gitignore', 'editorconfig', 'lock']);

function publicMimeFor(name) {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  if (ext === 'pdf') return { type: 'application/pdf', inline: true };
  if (IMG_TYPES[ext]) return { type: IMG_TYPES[ext], inline: true };
  if (MEDIA_TYPES[ext]) return { type: MEDIA_TYPES[ext], inline: true };
  if (TEXT_TYPES.has(ext)) return { type: 'text/plain; charset=utf-8', inline: true };
  return { type: 'application/octet-stream', inline: false };
}

// ---- simple mutating-request rate limiter per IP ----
const rate = new Map(); // ip -> [timestamps]
function rateLimited(ip) {
  const now = Date.now();
  const arr = (rate.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  rate.set(ip, arr);
  return arr.length > 300;
}

function clientIp(req) {
  return (req.socket.remoteAddress || '').replace('::ffff:', '') || 'unknown';
}

function ownerFrom(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[cookieName()];
  return sessionForToken(token);
}

const routes = [];
function route(method, pattern, handler) { routes.push({ method, re: new RegExp('^' + pattern + '$'), handler }); }
const P = '([^/]+)';

// ---- session / auth ----
route('GET', '/api/session', async ({ req, res }) => {
  const s = ownerFrom(req);
  json(res, 200, { owner: !!s });
});

route('POST', '/api/login', async ({ req, res }) => {
  const body = await readJson(req);
  const ip = clientIp(req);
  const r = attemptLogin(ip, body.passphrase);
  if (!r.ok) {
    await audit({ action: 'auth.login', result: 'rejected', note: r.rateLimited ? 'rate limited' : 'wrong passphrase' });
    if (r.rateLimited) throw new HttpError(429, 'too many attempts — wait a minute');
    throw new HttpError(401, 'wrong passphrase');
  }
  await audit({ action: 'auth.login', result: 'ok' });
  json(res, 200, { owner: true }, { 'Set-Cookie': loginCookie(r.token) });
});

route('POST', '/api/logout', async ({ req, res }) => {
  const cookies = parseCookies(req.headers.cookie || '');
  logout(cookies[cookieName()]);
  json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
});

// ---- bootstrap / status ----
route('GET', '/api/bootstrap', async ({ req, res }) => {
  const c = getConfig();
  json(res, 200, {
    config: publicConfig(),
    settings: currentSettings(),
    layout: currentLayout(),
    wallpapers: WALLPAPERS,
    customWallpapers: await listCustom(),
    limits: { maxUploadFileMiB: c.maxUploadFileMiB, maxTextEditMiB: c.maxTextEditMiB },
  });
});

route('GET', '/api/about', async ({ req, res }) => {
  json(res, 200, buildAbout());
});

route('GET', '/api/status', async ({ req, res }) => {
  const st = await status();
  let trash = { files: 0, bytes: 0 };
  try {
    const tr = await store.listTrash();
    trash = { files: tr.length, bytes: tr.reduce((a, x) => a + (Number(x.size) || 0), 0) };
  } catch { /* ignore */ }
  json(res, 200, { ...st, trash });
});

// ---- storage breakdown, recent, wallpapers (Phase 3) ----
route('GET', '/api/storage', async ({ req, res }) => {
  const st = await status();
  const bd = await store.storageBreakdown();
  json(res, 200, {
    capturedAt: st.ts,
    quotaBytes: st.storage.quotaBytes,
    usedBytes: st.storage.usedBytes,
    quotaBasis: st.storage.quotaBasis,
    runtimeFs: st.storage.runtimeFs,
    trashBytes: bd.trashBytes,
    nonTrashBytes: bd.nonTrashBytes,
    categories: bd.categories,
    largest: bd.largest,
  });
});

route('GET', '/api/recent', async ({ req, res, url }) => {
  const limit = Number(url.searchParams.get('limit') || 50);
  json(res, 200, { capturedAt: new Date().toISOString(), entries: await store.recentFiles(limit) });
});

route('GET', '/api/wallpapers', async ({ req, res }) => {
  json(res, 200, { presets: WALLPAPERS, custom: await listCustom() });
});

route('POST', '/api/wallpaper', async ({ req, res }) => {
  const buf = await readBody(req, 8 * 1024 * 1024 + 4096);
  try {
    const w = await addCustom(buf);
    await audit({ action: 'wallpaper.add', target: w.id, result: 'ok' });
    json(res, 200, { ...w, wallpaper: `custom:${w.id}` });
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'wallpaper.add', target: null, result: 'rejected', note: err.message });
    throw err;
  }
});

route('DELETE', '/api/wallpaper/' + P, async ({ req, res, url }) => {
  const id = url.pathname.split('/').pop();
  try {
    await removeCustom(id);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'wallpaper.delete', target: id, result: 'rejected', note: err.message });
    throw err;
  }
  if (currentSettings().wallpaper === `custom:${id}`) {
    await saveSettings(validatePatch({ wallpaper: 'cream' }, currentSettings()));
  }
  await audit({ action: 'wallpaper.delete', target: id, result: 'ok' });
  json(res, 200, { ok: true, wallpaper: currentSettings().wallpaper });
});

route('GET', '/api/wallpaper/file/' + P, async ({ req, res, url }) => {
  const id = url.pathname.split('/').pop();
  const f = await findCustom(id);
  if (!f) throw new HttpError(404, 'wallpaper not found');
  res.writeHead(200, {
    'Content-Type': f.mime,
    'Content-Length': f.size,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
  });
  createReadStream(f.abs).pipe(res);
});

// ---- filesystem actions ----
route('GET', '/api/fs/list', async ({ req, res, url }) => {
  const p = url.searchParams.get('path') || 'v:/';
  const q = url.searchParams.get('q') || '';
  const recursive = url.searchParams.get('recursive') === '1';
  const sort = url.searchParams.get('sort') || 'name';
  const order = url.searchParams.get('order') || 'asc';
  const foldersFirst = url.searchParams.get('foldersFirst') !== '0';
  const out = await store.listDir(p, { q, recursive, sort, order, foldersFirst });
  json(res, 200, out);
});

route('GET', '/api/fs/stat', async ({ req, res, url }) => {
  json(res, 200, await store.statEntry(url.searchParams.get('path') || 'v:/'));
});

route('GET', '/api/fs/raw', async ({ req, res, url }) => {
  const vp = url.searchParams.get('path') || '';
  const download = url.searchParams.get('download') === '1';
  const segs = store.parseVPath(vp);
  const abs = store.absPath(segs);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st || st.isSymbolicLink()) throw new HttpError(404, 'not found');
  if (st.isDirectory()) throw new HttpError(400, 'is a folder');
  const name = segs[segs.length - 1];
  const mime = publicMimeFor(name);
  const headers = {
    'Content-Type': mime.type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=0, must-revalidate',
  };
  const disp = download || !mime.inline ? 'attachment' : 'inline';
  headers['Content-Disposition'] = `${disp}; filename*=UTF-8''${encodeURIComponent(name)}`;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] === '' ? null : Number(m[1]);
      let end = m[2] === '' ? null : Number(m[2]);
      if (start === null && end !== null) { start = Math.max(0, st.size - end); end = st.size - 1; }
      if (start === null) start = 0;
      if (end === null || end >= st.size) end = st.size - 1;
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      createReadStream(abs, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { ...headers, 'Accept-Ranges': 'bytes', 'Content-Length': st.size });
  createReadStream(abs).pipe(res);
});

route('POST', '/api/fs/mkdir', async ({ req, res }) => {
  const b = await readJson(req);
  const e = await store.mkdirIn(b.dir || 'v:/', b.name);
  await audit({ action: 'fs.mkdir', target: e.path, result: 'ok' });
  json(res, 200, e);
});

route('POST', '/api/fs/touch', async ({ req, res }) => {
  const b = await readJson(req);
  const e = await store.touchIn(b.dir || 'v:/', b.name);
  await audit({ action: 'fs.create', target: e.path, result: 'ok' });
  json(res, 200, e);
});

route('POST', '/api/fs/rename', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const e = await store.renameEntry(b.path, b.name);
    await audit({ action: 'fs.rename', target: e.path, result: 'ok', note: `from ${b.path}` });
    json(res, 200, e);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'fs.rename', target: b.path, result: 'rejected', note: err.message });
    throw err;
  }
});

route('POST', '/api/fs/copy', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const out = await store.copyEntries(b.sources || [], b.dest || 'v:/', b.mode);
    await audit({ action: 'fs.copy', target: (b.sources || []).join(','), result: 'ok', note: `→ ${b.dest}` });
    json(res, 200, { results: out });
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'fs.copy', target: (b.sources || []).join(','), result: 'rejected', note: err.message });
    throw err;
  }
});

route('POST', '/api/fs/move', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const out = await store.moveEntries(b.sources || [], b.dest || 'v:/', b.mode);
    await audit({ action: 'fs.move', target: (b.sources || []).join(','), result: 'ok', note: `→ ${b.dest}` });
    json(res, 200, { results: out });
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'fs.move', target: (b.sources || []).join(','), result: 'rejected', note: err.message });
    throw err;
  }
});

// ---- uploads ----
route('POST', '/api/upload/begin', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const out = await beginUpload({ dir: b.dir || 'v:/', name: b.name, size: b.size, mode: b.mode });
    json(res, 200, out);
  } catch (err) {
    if (err instanceof HttpError && err.status !== 409) {
      await audit({ action: 'upload.rejected', target: `${b.dir || 'v:/'}/${b.name || ''}`, result: 'rejected', note: err.message });
    }
    throw err;
  }
});

route('PUT', '/api/upload/chunk', async ({ req, res, url }) => {
  const id = url.searchParams.get('id') || '';
  const offset = url.searchParams.get('offset') || '0';
  const buf = await readBody(req, 12 * 1024 * 1024);
  json(res, 200, await writeChunk(id, offset, buf));
});

route('POST', '/api/upload/complete', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const out = await completeUpload(b.id);
    if (out.entry) await audit({ action: 'upload.commit', target: out.entry.path, result: 'ok' });
    json(res, 200, out);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'upload.commit', target: b.id, result: 'rejected', note: err.message });
    throw err;
  }
});

route('POST', '/api/upload/abort', async ({ req, res }) => {
  const b = await readJson(req);
  json(res, 200, await abortUpload(b.id));
});

// ---- text write (editor saves; server-side version check) ----
route('POST', '/api/fs/write', async ({ req, res }) => {
  const b = await readJson(req, 4 * 1024 * 1024);
  const cfg = getConfig();
  if (typeof b.content !== 'string') throw new HttpError(400, 'content must be a string');
  if (Buffer.byteLength(b.content, 'utf8') > cfg.maxTextEditMiB * 1024 * 1024) {
    throw new HttpError(413, `text is larger than the ${cfg.maxTextEditMiB} MiB editing limit — open it read-only in Preview`);
  }
  try {
    const e = await store.writeTextEntry(b.path, b.content, { baseVersion: b.baseVersion, force: !!b.force, create: !!b.create });
    await audit({ action: 'fs.write', target: e.path, result: 'ok' });
    json(res, 200, e);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'fs.write', target: String(b.path || ''), result: 'rejected', note: err.message });
    throw err;
  }
});

// ---- terminal (English-only allowlisted interpreter; never a shell) ----
route('GET', '/api/terminal/sessions', async ({ req, res }) => {
  json(res, 200, { sessions: listSessions() });
});

route('POST', '/api/terminal/session', async ({ req, res }) => {
  json(res, 200, await createSession());
});

route('POST', '/api/terminal/close', async ({ req, res }) => {
  const b = await readJson(req);
  json(res, 200, await closeSession(b.id));
});

route('POST', '/api/terminal/run', async ({ req, res }) => {
  const b = await readJson(req);
  const out = await runTerminal(b.id, b.line, { cols: b.cols });
  json(res, 200, { ...out, prompt: out.prompt || promptFor({ id: b.id, cwd: out.cwd }) });
});

route('POST', '/api/terminal/complete', async ({ req, res }) => {
  const b = await readJson(req);
  json(res, 200, await completeTerminal(b.id, b.line));
});

// ---- settings / audit ----
route('GET', '/api/settings', async ({ req, res }) => json(res, 200, currentSettings()));

route('POST', '/api/settings', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const next = validatePatch(b, currentSettings());
    await saveSettings(next);
    await audit({ action: 'settings.save', target: Object.keys(b).join(','), result: 'ok' });
    json(res, 200, next);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'settings.save', target: Object.keys(b).join(','), result: 'rejected', note: err.message });
    throw err;
  }
});

route('GET', '/api/audit', async ({ req, res, url }) => {
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 200)));
  json(res, 200, { entries: await readAudit(limit) });
});

route('GET', '/api/layout', async ({ req, res }) => json(res, 200, currentLayout()));

route('POST', '/api/layout', async ({ req, res }) => {
  const b = await readJson(req);
  const next = validateLayoutPatch(b, currentLayout());
  await saveLayout(next);
  await audit({ action: 'layout.save', target: Object.keys(b).join(','), result: 'ok' });
  json(res, 200, next);
});

// ---- Trash (Phase 4: delete mode end-to-end) ----
route('GET', '/api/trash', async ({ req, res }) => {
  const items = await store.listTrash();
  items.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  json(res, 200, { items, total: items.length, bytes: items.reduce((a, x) => a + (Number(x.size) || 0), 0) });
});

route('POST', '/api/trash/trash', async ({ req, res }) => {
  const b = await readJson(req);
  const paths = Array.isArray(b.paths) ? b.paths.filter((p) => typeof p === 'string') : [];
  if (!paths.length) throw new HttpError(400, 'paths must be a non-empty array');
  const results = [];
  for (const p of paths) {
    try { results.push({ path: p, ok: true, ...(await store.trashEntry(p)) }); }
    catch (err) { results.push({ path: p, ok: false, error: err instanceof HttpError ? err.message : 'failed' }); }
  }
  const okCount = results.filter((r) => r.ok).length;
  await audit({ action: 'trash.trash', target: paths.join(','), result: okCount ? 'ok' : 'rejected', note: `${okCount}/${paths.length}` });
  json(res, 200, { results });
});

route('POST', '/api/trash/restore', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const e = await store.trashRestore(b.id, b.mode);
    await audit({ action: 'trash.restore', target: String(b.id), result: 'ok', note: e.path || '' });
    json(res, 200, e);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'trash.restore', target: String(b.id), result: 'rejected', note: err.message });
    throw err;
  }
});

route('POST', '/api/trash/delete', async ({ req, res }) => {
  const b = await readJson(req);
  try {
    const out = await store.trashDelete(b.id);
    await audit({ action: 'trash.delete', target: String(b.id), result: 'ok' });
    json(res, 200, out);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'trash.delete', target: String(b.id), result: 'rejected', note: err.message });
    throw err;
  }
});

route('POST', '/api/trash/empty', async ({ req, res }) => {
  const out = await store.trashEmpty();
  await audit({ action: 'trash.empty', target: null, result: 'ok', note: `${out.removed} removed` });
  json(res, 200, out);
});

route('GET', '/api/trash/raw', async ({ req, res, url }) => {
  const id = url.searchParams.get('id') || '';
  const download = url.searchParams.get('download') === '1';
  const { abs, meta } = await store.trashRawPath(id);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new HttpError(404, 'trashed content is missing');
  const mime = publicMimeFor(meta.name);
  const headers = {
    'Content-Type': mime.type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=0, must-revalidate',
    'Content-Disposition': `${download || !mime.inline ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
  };
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  createReadStream(abs).pipe(res);
});

// ---- ZIP export + ZIP contents listing ----
route('GET', '/api/zip', async ({ req, res, url }) => {
  const cfg = getConfig();
  const paths = (url.searchParams.get('paths') || '').split(',').map((x) => x.trim()).filter(Boolean);
  try {
    const { entries } = await collectEntries(store, paths, { maxEntries: cfg.zipExportMaxEntries, maxBytes: cfg.zipExportMaxMiB * 1024 * 1024 });
    const plan = await prepareZip(entries);
    const base = (url.searchParams.get('name') || (paths.length === 1 ? paths[0].split('/').pop() || 'export' : 'workspace')).replace(/[^\w.\-]/g, '_') || 'export';
    const filename = base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': plan.total,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    await audit({ action: 'zip.export', target: paths.join(',') || 'v:/', result: 'ok', note: `${entries.length} entries, ${plan.total} bytes` });
    await streamZip(res, plan);
  } catch (err) {
    if (err instanceof HttpError) await audit({ action: 'zip.export', target: paths.join(',') || 'v:/', result: 'rejected', note: err.message });
    throw err;
  }
});

route('GET', '/api/zip/list', async ({ req, res, url }) => {
  const vp = url.searchParams.get('path') || '';
  const segs = store.parseVPath(vp);
  const abs = store.absPath(segs);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new HttpError(404, 'not found');
  if (st.size > 512 * 1024 * 1024) throw new HttpError(413, 'archive is too large to list');
  const out = await listZip(abs);
  json(res, 200, { path: vp, ...out });
});

// ---- static files ----
async function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  rel = decodeURIComponent(rel);
  if (rel.includes('\0')) throw new HttpError(400, 'bad path');
  const abs = path.normalize(path.join(WEB_DIR, rel));
  if (!abs.startsWith(WEB_DIR)) throw new HttpError(400, 'bad path');
  let st;
  try { st = await fs.stat(abs); } catch { throw new HttpError(404, 'not found'); }
  if (st.isDirectory()) throw new HttpError(404, 'not found');
  const ext = path.extname(abs).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache',
  };
  if (ext === '.html') headers['Content-Security-Policy'] = CSP;
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  createReadStream(abs).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      if (pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && rateLimited(clientIp(req))) throw new HttpError(429, 'too many requests');
        const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
        if (!r) throw new HttpError(404, 'unknown endpoint');
        // owner gate: everything except session state and login
        if (!['/api/session', '/api/login'].includes(pathname)) {
          const owner = ownerFrom(req);
          if (!owner) throw new HttpError(401, 'locked');
        }
        await sweepExpired();
        await r.handler({ req, res, url });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
      await serveStatic(req, res, pathname);
    } catch (err) {
      if (!res.headersSent) jsonError(res, err);
      else res.end();
    }
  });
}

export async function start() {
  await ensureConfig();
  await ensureAuth();
  await store.ensureWorkspace();
  await loadSettings();
  await loadLayout();
  await initUploads();
  await loadTerminal();
  await initWallpapers();
  const cfg = getConfig();
  const port = Number(process.env.PORT || cfg.port || 9130);
  const host = process.env.HOST || cfg.host || '127.0.0.1';
  const server = createServer();
  await new Promise((resolve) => server.listen(port, host, resolve));
  console.log(`Muse OS listening on http://${host}:${port} (data: ${DATA_DIR})`);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((e) => { console.error(e); process.exit(1); });
}
