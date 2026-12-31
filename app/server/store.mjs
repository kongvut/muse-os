// Virtual workspace store: logical paths under v:/ mapped to DATA_DIR/workspace.
// All path handling is server-side; no symlinks are created or followed.
import { promises as fs } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';
import { HttpError } from './util.mjs';

const ROOT = path.join(DATA_DIR, 'workspace');
const META_PATH = path.join(DATA_DIR, 'meta.json');

let meta = { versions: {} };
let metaLoaded = false;
let metaWriteChain = Promise.resolve();

async function loadMeta() {
  if (metaLoaded) return;
  try { meta = JSON.parse(await fs.readFile(META_PATH, 'utf8')); } catch { meta = { versions: {} }; }
  if (!meta.versions) meta.versions = {};
  metaLoaded = true;
}
function saveMeta() {
  metaWriteChain = metaWriteChain.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = META_PATH + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(meta), { mode: 0o600 });
    await fs.rename(tmp, META_PATH);
  }).catch(() => {});
  return metaWriteChain;
}

export async function ensureWorkspace() {
  await fs.mkdir(ROOT, { recursive: true, mode: 0o700 });
  await loadMeta();
}

/** Validate + normalise a single file name. Throws HttpError(400). */
export function validateName(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'name must be a string');
  let name = raw;
  // trim leading/trailing spaces and dots
  name = name.replace(/^[\s.]+/, '').replace(/[\s.]+$/, '');
  if (!name) throw new HttpError(400, 'name cannot be empty');
  if (name.length > 255) throw new HttpError(400, 'name is too long (max 255 characters)');
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'name contains control characters');
  if (name.includes('/') || name.includes('\\')) throw new HttpError(400, 'name cannot contain path separators');
  if (name === '.' || name === '..') throw new HttpError(400, 'invalid name');
  return name;
}

export function parseVPath(vpath) {
  if (typeof vpath !== 'string') throw new HttpError(400, 'path must be a string');
  if (vpath === 'v:' || vpath === 'v:/') return [];
  if (!vpath.startsWith('v:/')) throw new HttpError(400, 'paths must start with v:/');
  const rest = vpath.slice(3);
  const segs = rest.split('/');
  const out = [];
  for (const s of segs) {
    if (s === '') continue; // tolerate trailing slash
    if (s === '.' || s === '..') throw new HttpError(400, 'path traversal is not allowed');
    if (/[\u0000-\u001f\u007f]/.test(s)) throw new HttpError(400, 'path contains control characters');
    if (s.includes('\\')) throw new HttpError(400, 'path contains a backslash');
    if (s.length > 255) throw new HttpError(400, 'path segment too long');
    out.push(s);
  }
  return out;
}

export function vpathOf(segs) { return 'v:/' + segs.join('/'); }

export function absPath(segs) {
  const abs = path.join(ROOT, ...segs);
  const rel = path.relative(ROOT, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new HttpError(400, 'path escapes the workspace');
  return abs;
}

async function lstatOrNull(abs) {
  try { return await fs.lstat(abs); } catch { return null; }
}

async function requireDir(abs) {
  const st = await lstatOrNull(abs);
  if (!st) throw new HttpError(404, 'folder not found');
  if (st.isSymbolicLink()) throw new HttpError(400, 'symlinks are not supported');
  if (!st.isDirectory()) throw new HttpError(400, 'not a folder');
  return st;
}

export function getVersion(vpath) { return meta.versions[vpath] || 1; }
export function bumpVersion(vpath) {
  const v = (meta.versions[vpath] || 1) + 1;
  meta.versions[vpath] = v;
  saveMeta();
  return v;
}
function dropVersion(vpath) { delete meta.versions[vpath]; saveMeta(); }

async function entryOf(segs, abs, st) {
  const name = segs.length ? segs[segs.length - 1] : '';
  const vpath = vpathOf(segs);
  if (!st || st.isSymbolicLink()) return null;
  if (st.isDirectory()) {
    return { name, path: vpath, type: 'folder', size: 0, modified: st.mtime.toISOString(), created: st.birthtime?.toISOString?.() || null };
  }
  if (!st.isFile()) return null;
  return {
    name, path: vpath, type: 'file', size: st.size,
    modified: st.mtime.toISOString(), created: st.birthtime?.toISOString?.() || null,
    version: getVersion(vpath),
  };
}

export async function statEntry(vpath) {
  const segs = parseVPath(vpath);
  const abs = absPath(segs);
  const st = await lstatOrNull(abs);
  if (!st || st.isSymbolicLink()) throw new HttpError(404, 'not found');
  return entryOf(segs, abs, st);
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortEntries(entries, sort = 'name', order = 'asc', foldersFirst = true) {
  const cmpName = (a, b) => collator.compare(a.name, b.name);
  const base = {
    name: cmpName,
    size: (a, b) => (a.size - b.size) || cmpName(a, b),
    type: (a, b) => cmpName({ name: a.type === 'folder' ? '' : a.name }, { name: b.type === 'folder' ? '' : b.name }) || cmpName(a, b),
    modified: (a, b) => String(a.modified).localeCompare(String(b.modified)) || cmpName(a, b),
  }[sort] || cmpName;
  const dir = order === 'desc' ? -1 : 1;
  return entries.sort((a, b) => {
    if (foldersFirst && a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return dir * base(a, b);
  });
}

const MAX_RESULTS = 200;

export async function listDir(vpath, opts = {}) {
  const { q = '', recursive = false, sort = 'name', order = 'asc', foldersFirst = true, cap = MAX_RESULTS } = opts;
  const segs = parseVPath(vpath);
  const abs = absPath(segs);
  await requireDir(abs);
  const needle = String(q || '').trim().toLowerCase();
  const out = [];
  let truncated = false;

  async function walk(dirSegs, dirAbs, depth) {
    let names;
    try { names = await fs.readdir(dirAbs, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (d.name === '.muse-trash') continue;
      const childSegs = [...dirSegs, d.name];
      const childAbs = path.join(dirAbs, d.name);
      const st = await lstatOrNull(childAbs);
      const e = await entryOf(childSegs, childAbs, st);
      if (!e) continue;
      const match = !needle || e.name.toLowerCase().includes(needle);
      if (match) {
        if (out.length >= cap) { truncated = true; return; }
        out.push(e);
      }
      if (e.type === 'folder' && (recursive || needle) && depth < 8) {
        await walk(childSegs, childAbs, depth + 1);
        if (truncated) return;
      }
    }
  }
  await walk(segs, abs, 0);
  sortEntries(out, sort, order, foldersFirst);
  return { path: vpathOf(segs), entries: out, truncated, total: out.length };
}

export async function usedBytes() {
  let total = 0;
  async function walk(abs, inTrash) {
    let names;
    try { names = await fs.readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      const child = path.join(abs, d.name);
      const st = await lstatOrNull(child);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        await walk(child, inTrash || d.name === '.muse-trash');
        continue;
      }
      if (!st.isFile()) continue;
      if ((inTrash || abs.includes(`${path.sep}.muse-trash${path.sep}`)) && d.name === 'meta.json') continue;
      total += st.size;
    }
  }
  await walk(ROOT, false);
  return total;
}

export async function mkdirIn(dirVpath, rawName) {
  const dirSegs = parseVPath(dirVpath);
  const name = validateName(rawName);
  const abs = absPath([...dirSegs, name]);
  await requireDir(absPath(dirSegs));
  if (await lstatOrNull(abs)) throw new HttpError(409, 'an item with that name already exists');
  await fs.mkdir(abs);
  return statEntry(vpathOf([...dirSegs, name]));
}

export async function touchIn(dirVpath, rawName) {
  const dirSegs = parseVPath(dirVpath);
  const name = validateName(rawName);
  const abs = absPath([...dirSegs, name]);
  await requireDir(absPath(dirSegs));
  if (await lstatOrNull(abs)) throw new HttpError(409, 'an item with that name already exists');
  const fh = await fs.open(abs, 'wx', 0o644);
  await fh.close();
  return statEntry(vpathOf([...dirSegs, name]));
}

function splitExt(name) {
  const i = name.lastIndexOf('.');
  if (i <= 0) return [name, ''];
  return [name.slice(0, i), name.slice(i)];
}

export async function uniqueNameIn(dirAbs, name) {
  const [base, ext] = splitExt(name);
  let n = 0;
  for (;;) {
    const candidate = n === 0 ? name : `${base} (${n})${ext}`;
    if (!(await lstatOrNull(path.join(dirAbs, candidate)))) return candidate;
    n += 1;
    if (n > 1000) throw new HttpError(409, 'could not find a free name');
  }
}

/** Resolve a collision for a target name inside dirAbs.
 *  mode: undefined → return {conflict:name} (caller answers 409), 'keep-both' | 'replace' | 'cancel'
 */
async function resolveCollision(dirSegs, dirAbs, name, mode) {
  const existing = await lstatOrNull(path.join(dirAbs, name));
  if (!existing) return { finalName: name };
  if (!mode) return { conflict: name };
  if (mode === 'cancel') return { cancelled: true };
  if (mode === 'keep-both') return { finalName: await uniqueNameIn(dirAbs, name) };
  if (mode === 'replace') {
    if (existing.isDirectory()) throw new HttpError(409, 'cannot replace a folder — choose Keep both or rename it first');
    return { finalName: name, replace: true };
  }
  throw new HttpError(400, 'mode must be keep-both, replace or cancel');
}

export async function renameEntry(vpath, rawNewName) {
  const segs = parseVPath(vpath);
  if (!segs.length) throw new HttpError(400, 'cannot rename the workspace root');
  const name = validateName(rawNewName);
  const parentSegs = segs.slice(0, -1);
  const parentAbs = absPath(parentSegs);
  await requireDir(parentAbs);
  const oldAbs = absPath(segs);
  const st = await lstatOrNull(oldAbs);
  if (!st || st.isSymbolicLink()) throw new HttpError(404, 'not found');
  const oldName = segs[segs.length - 1];
  if (name === oldName) return statEntry(vpath);
  if (await lstatOrNull(path.join(parentAbs, name))) throw new HttpError(409, 'a file or folder with that name already exists');
  const newAbs = path.join(parentAbs, name);
  await fs.rename(oldAbs, newAbs);
  // move version bookkeeping
  const oldVp = vpathOf(segs);
  const newVp = vpathOf([...parentSegs, name]);
  if (meta.versions[oldVp]) { meta.versions[newVp] = meta.versions[oldVp]; delete meta.versions[oldVp]; saveMeta(); }
  return statEntry(newVp);
}

function destForDestDir(destVpath) {
  const destSegs = parseVPath(destVpath);
  return { destSegs, destAbs: absPath(destSegs) };
}

async function copyRecursive(srcAbs, dstAbs) {
  const st = await lstatOrNull(srcAbs);
  if (!st || st.isSymbolicLink()) throw new HttpError(400, 'unsupported source');
  if (st.isDirectory()) {
    await fs.mkdir(dstAbs, { recursive: true });
    const names = await fs.readdir(srcAbs);
    for (const n of names) await copyRecursive(path.join(srcAbs, n), path.join(dstAbs, n));
  } else if (st.isFile()) {
    await fs.copyFile(srcAbs, dstAbs);
  }
}

export async function copyEntries(sources, destVpath, mode) {
  const { destSegs, destAbs } = destForDestDir(destVpath);
  await requireDir(destAbs);
  const results = [];
  for (const srcVpath of sources) {
    const segs = parseVPath(srcVpath);
    if (!segs.length) throw new HttpError(400, 'cannot copy the workspace root');
    // refuse copying a folder into its own descendant
    const destStr = vpathOf(destSegs);
    if (destStr === vpathOf(segs) || destStr.startsWith(vpathOf(segs) + '/')) {
      throw new HttpError(400, 'cannot copy a folder into itself');
    }
    const srcAbs = absPath(segs);
    const st = await lstatOrNull(srcAbs);
    if (!st || st.isSymbolicLink()) throw new HttpError(404, `not found: ${srcVpath}`);
    const name = segs[segs.length - 1];
    const col = await resolveCollision(destSegs, destAbs, name, mode);
    if (col.conflict) throw new HttpError(409, 'name collision', { conflict: col.conflict });
    if (col.cancelled) { results.push({ path: srcVpath, cancelled: true }); continue; }
    const finalAbs = path.join(destAbs, col.finalName);
    if (path.resolve(finalAbs) === path.resolve(srcAbs)) {
      results.push(await statEntry(vpathOf([...destSegs, col.finalName])));
      continue;
    }
    if (col.replace) await fs.rm(finalAbs, { force: true, recursive: false });
    if (st.isDirectory()) {
      if (col.replace) throw new HttpError(409, 'cannot replace a folder — choose Keep both');
      await copyRecursive(srcAbs, finalAbs);
    } else {
      await fs.copyFile(srcAbs, finalAbs);
    }
    const newVp = vpathOf([...destSegs, col.finalName]);
    if (col.replace) bumpVersion(newVp);
    results.push(await statEntry(newVp));
  }
  return results;
}

export async function moveEntries(sources, destVpath, mode) {
  const { destSegs, destAbs } = destForDestDir(destVpath);
  await requireDir(destAbs);
  const results = [];
  for (const srcVpath of sources) {
    const segs = parseVPath(srcVpath);
    if (!segs.length) throw new HttpError(400, 'cannot move the workspace root');
    const destStr = vpathOf(destSegs);
    if (destStr === vpathOf(segs) || destStr.startsWith(vpathOf(segs) + '/')) {
      throw new HttpError(400, 'cannot move a folder into itself');
    }
    const srcAbs = absPath(segs);
    const st = await lstatOrNull(srcAbs);
    if (!st || st.isSymbolicLink()) throw new HttpError(404, `not found: ${srcVpath}`);
    const parentAbs = path.dirname(srcAbs);
    if (path.dirname(srcAbs) === destAbs) {
      // moving into the same folder is a no-op (or a collision with itself)
      if (mode !== 'keep-both') { results.push(await statEntry(srcVpath)); continue; }
    }
    const name = segs[segs.length - 1];
    const col = await resolveCollision(destSegs, destAbs, name, mode);
    if (col.conflict) throw new HttpError(409, 'name collision', { conflict: col.conflict });
    if (col.cancelled) { results.push({ path: srcVpath, cancelled: true }); continue; }
    const finalAbs = path.join(destAbs, col.finalName);
    if (col.replace) await fs.rm(finalAbs, { force: true });
    await fs.rename(srcAbs, finalAbs);
    const oldVp = vpathOf(segs);
    const newVp = vpathOf([...destSegs, col.finalName]);
    if (meta.versions[oldVp]) { meta.versions[newVp] = meta.versions[oldVp]; delete meta.versions[oldVp]; saveMeta(); }
    results.push(await statEntry(newVp));
  }
  return results;
}

// ---- commit helpers used by uploads ----
export async function commitUploadPart(partAbs, dirVpath, rawName, mode) {
  const dirSegs = parseVPath(dirVpath);
  const dirAbs = absPath(dirSegs);
  await requireDir(dirAbs);
  const name = validateName(rawName);
  const col = await resolveCollision(dirSegs, dirAbs, name, mode);
  if (col.conflict) return { conflict: col.conflict };
  if (col.cancelled) return { cancelled: true };
  const finalAbs = path.join(dirAbs, col.finalName);
  await fs.rename(partAbs, finalAbs);
  const vpath = vpathOf([...dirSegs, col.finalName]);
  if (col.replace) bumpVersion(vpath);
  else if (!meta.versions[vpath]) { meta.versions[vpath] = 1; saveMeta(); }
  return statEntry(vpath);
}

export { ROOT as WORKSPACE_ROOT, dropVersion };

/** Pre-flight collision check for an upload target. */
export async function checkUploadTarget(dirVpath, name, mode) {
  const dirSegs = parseVPath(dirVpath);
  const dirAbs = absPath(dirSegs);
  await requireDir(dirAbs);
  const existing = await lstatOrNull(path.join(dirAbs, name));
  if (!existing) return { ok: true };
  if (!mode) return { conflict: name };
  if (mode === 'cancel') return { cancelled: true };
  if (mode === 'replace' && existing.isDirectory()) throw new HttpError(409, 'cannot replace a folder — choose Keep both');
  return { ok: true };
}

// ---- text write (editor saves) with version check ----
export async function writeTextEntry(vpath, content, { baseVersion, force = false, create = false } = {}) {
  const segs = parseVPath(vpath);
  if (!segs.length) throw new HttpError(400, 'cannot write to the workspace root');
  validateName(segs[segs.length - 1]);
  const parentAbs = absPath(segs.slice(0, -1));
  await requireDir(parentAbs);
  const abs = absPath(segs);
  const st = await lstatOrNull(abs);
  if (st && st.isSymbolicLink()) throw new HttpError(400, 'symlinks are not supported');
  if (st && st.isDirectory()) throw new HttpError(400, 'is a folder');
  const currentVersion = getVersion(vpath);
  if (!st) {
    if (!create) throw new HttpError(404, 'not found');
  } else if (!force) {
    if (baseVersion === undefined || baseVersion === null) throw new HttpError(400, 'baseVersion is required');
    if (Number(baseVersion) !== currentVersion) {
      throw new HttpError(409, 'version conflict', { conflict: true, currentVersion, currentSize: st.size });
    }
  }
  const tmp = abs + '.muse-tmp-' + crypto.randomBytes(4).toString('hex');
  await fs.writeFile(tmp, content, { mode: 0o644 });
  await fs.rename(tmp, abs);
  let v;
  if (st) v = bumpVersion(vpath);
  else { meta.versions[vpath] = 1; await saveMeta(); v = 1; }
  return { ...(await statEntry(vpath)), version: v };
}

// ---- trash (soft delete; Phase 4 surfaces it in the UI) ----
export async function trashEntry(vpath) {
  const segs = parseVPath(vpath);
  if (!segs.length) throw new HttpError(400, 'cannot trash the workspace root');
  const abs = absPath(segs);
  const st = await lstatOrNull(abs);
  if (!st || st.isSymbolicLink()) throw new HttpError(404, 'No such file or directory');
  const name = segs[segs.length - 1];
  const id = crypto.randomBytes(6).toString('hex');
  const tdir = path.join(ROOT, '.muse-trash', id);
  await fs.mkdir(tdir, { recursive: true, mode: 0o700 });
  await fs.rename(abs, path.join(tdir, name));
  const metaOut = { id, name, originalPath: vpathOf(segs), type: st.isDirectory() ? 'folder' : 'file', size: st.isDirectory() ? 0 : st.size, deletedAt: new Date().toISOString() };
  await fs.writeFile(path.join(tdir, 'meta.json'), JSON.stringify(metaOut), { mode: 0o600 });
  return metaOut;
}

export async function listTrash() {
  const base = path.join(ROOT, '.muse-trash');
  let ids = [];
  try { ids = await fs.readdir(base); } catch { return []; }
  const out = [];
  for (const id of ids) {
    try { out.push(JSON.parse(await fs.readFile(path.join(base, id, 'meta.json'), 'utf8'))); } catch { /* skip */ }
  }
  return out;
}

// ---- Phase 3: storage breakdown, largest files, recent files ----
const CATEGORY = (() => {
  const map = new Map();
  const add = (cat, exts) => exts.forEach((e) => map.set(e, cat));
  add('images', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'ico', 'heic', 'heif']);
  add('video', ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'mpeg', 'mpg', 'ogv']);
  add('audio', ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'wma', 'aiff']);
  add('documents', ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub', 'pages', 'numbers']);
  add('text', ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'html', 'htm', 'xml', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'sql', 'sh', 'bash', 'zsh', 'svg', 'env', 'gitignore', 'editorconfig', 'lock']);
  add('archives', ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'zst']);
  return map;
})();

export function categoryOf(name) {
  const lower = String(name).toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  return CATEGORY.get(ext) || 'other';
}

export async function storageBreakdown() {
  const cats = { images: { bytes: 0, files: 0 }, video: { bytes: 0, files: 0 }, audio: { bytes: 0, files: 0 }, documents: { bytes: 0, files: 0 }, text: { bytes: 0, files: 0 }, archives: { bytes: 0, files: 0 }, other: { bytes: 0, files: 0 }, trash: { bytes: 0, files: 0 } };
  const largest = [];
  let usedNonTrash = 0;
  async function walk(abs, isTrash) {
    let names;
    try { names = await fs.readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      const child = path.join(abs, d.name);
      const st = await lstatOrNull(child);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        if (d.name === '.muse-trash' && !isTrash) { await walk(child, true); continue; }
        if (isTrash && d.name === 'meta.json') continue;
        await walk(child, isTrash);
        continue;
      }
      if (!st.isFile()) continue;
      if (isTrash) { if (d.name === 'meta.json') continue; cats.trash.bytes += st.size; cats.trash.files += 1; continue; }
      usedNonTrash += st.size;
      const cat = categoryOf(d.name);
      cats[cat].bytes += st.size; cats[cat].files += 1;
      largest.push({ name: d.name, path: vpathOf(path.relative(ROOT, abs).split(path.sep).filter(Boolean).concat([d.name])), size: st.size, modified: st.mtime.toISOString() });
    }
  }
  await walk(ROOT, false);
  largest.sort((a, b) => b.size - a.size);
  const trashBytes = cats.trash.bytes;
  return { usedBytes: usedNonTrash + trashBytes, nonTrashBytes: usedNonTrash, trashBytes, categories: Object.entries(cats).map(([key, v]) => ({ key, bytes: v.bytes, files: v.files })), largest: largest.slice(0, 10) };
}

export async function recentFiles(limit = 50) {
  const out = [];
  async function walk(abs) {
    let names;
    try { names = await fs.readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (d.name === '.muse-trash') continue;
      const child = path.join(abs, d.name);
      const st = await lstatOrNull(child);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) { await walk(child); continue; }
      if (!st.isFile()) continue;
      const segs = path.relative(ROOT, child).split(path.sep).filter(Boolean);
      const vp = vpathOf(segs);
      out.push({ name: d.name, path: vp, type: 'file', size: st.size, modified: st.mtime.toISOString(), version: getVersion(vp), kind: categoryOf(d.name) });
    }
  }
  await walk(ROOT);
  out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
  return out.slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
}

// ---- Phase 4: trash restore (collision-aware), permanent delete, empty ----
function trashDir(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{6,24}$/.test(id)) throw new HttpError(400, 'bad trash id');
  return path.join(ROOT, '.muse-trash', id);
}

export async function readTrashItem(id) {
  const dir = trashDir(id);
  let meta;
  try { meta = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8')); } catch { throw new HttpError(404, 'trash item not found'); }
  return { dir, meta };
}

export async function trashRestore(id, mode) {
  const { dir, meta } = await readTrashItem(id);
  const srcAbs = path.join(dir, meta.name);
  const st = await lstatOrNull(srcAbs);
  if (!st) throw new HttpError(404, 'trashed content is missing');
  const segs = parseVPath(meta.originalPath);
  const parentSegs = segs.slice(0, -1);
  const parentAbs = absPath(parentSegs);
  await fs.mkdir(parentAbs, { recursive: true });
  const existing = await lstatOrNull(path.join(parentAbs, meta.name));
  let finalName = meta.name;
  if (existing) {
    if (!mode) throw new HttpError(409, 'name collision', { conflict: meta.name, trashId: id });
    if (mode === 'cancel') return { cancelled: true };
    if (mode === 'keep-both') finalName = await uniqueNameIn(parentAbs, meta.name);
    else if (mode === 'replace') {
      if (existing.isDirectory()) throw new HttpError(409, 'cannot replace a folder — choose Keep both');
      await fs.rm(path.join(parentAbs, meta.name), { force: true });
    } else throw new HttpError(400, 'mode must be keep-both, replace or cancel');
  }
  await fs.rename(srcAbs, path.join(parentAbs, finalName));
  await fs.rm(dir, { recursive: true, force: true });
  const newVp = vpathOf([...parentSegs, finalName]);
  bumpVersion(newVp);
  return statEntry(newVp);
}

export async function trashDelete(id) {
  await readTrashItem(id);
  await fs.rm(trashDir(id), { recursive: true, force: true });
  return { ok: true, id };
}

export async function trashEmpty() {
  let ids = [];
  try { ids = await fs.readdir(path.join(ROOT, '.muse-trash')); } catch { return { removed: 0 }; }
  let removed = 0;
  for (const id of ids) {
    await fs.rm(path.join(ROOT, '.muse-trash', id), { recursive: true, force: true });
    removed += 1;
  }
  return { removed };
}

export async function trashRawPath(id) {
  const { dir, meta } = await readTrashItem(id);
  return { abs: path.join(dir, meta.name), meta };
}
