// Custom wallpaper store (owner-uploaded images). Stored under DATA_DIR/wallpapers.
// Images are served as image/* from their own route — never as HTML/script content.
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.mjs';
import { HttpError } from './util.mjs';

const DIR = path.join(DATA_DIR, 'wallpapers');
const MAX_BYTES = 8 * 1024 * 1024;
const ID_RE = /^[a-z0-9]{6,16}$/;

function extOf(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (buf.length >= 6 && buf.toString('ascii', 0, 4) === 'GIF8') return { ext: 'gif', mime: 'image/gif' };
  return null;
}

export async function initWallpapers() {
  await fs.mkdir(DIR, { recursive: true, mode: 0o700 });
}

export async function listCustom() {
  let names = [];
  try { names = await fs.readdir(DIR); } catch { return []; }
  const out = [];
  for (const f of names) {
    if (!/^[a-z0-9]{6,16}\.(png|jpg|webp|gif)$/.test(f)) continue;
    const st = await fs.stat(path.join(DIR, f)).catch(() => null);
    if (!st || !st.isFile()) continue;
    const id = f.slice(0, f.lastIndexOf('.'));
    out.push({ id, name: f, size: st.size, modified: st.mtime.toISOString() });
  }
  out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
  return out;
}

export async function addCustom(buf) {
  if (!buf || !buf.length) throw new HttpError(400, 'empty image');
  if (buf.length > MAX_BYTES) throw new HttpError(413, `image is larger than the ${MAX_BYTES / 1048576} MiB wallpaper limit`);
  const kind = extOf(buf);
  if (!kind) throw new HttpError(415, 'wallpaper must be a PNG, JPEG, WebP or GIF image', { refused: true });
  const id = crypto.randomBytes(5).toString('hex');
  await fs.mkdir(DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(DIR, `${id}.${kind.ext}`), buf, { mode: 0o600 });
  return { id, ext: kind.ext, size: buf.length };
}

export async function findCustom(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  for (const ext of ['png', 'jpg', 'webp', 'gif']) {
    const abs = path.join(DIR, `${id}.${ext}`);
    const st = await fs.stat(abs).catch(() => null);
    if (st && st.isFile()) {
      const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext];
      return { id, abs, mime, size: st.size };
    }
  }
  return null;
}

export async function removeCustom(id) {
  const f = await findCustom(id);
  if (!f) throw new HttpError(404, 'wallpaper not found');
  await fs.rm(f.abs, { force: true });
  return { ok: true };
}

export function customExistsSync(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return false;
  for (const ext of ['png', 'jpg', 'webp', 'gif']) {
    if (existsSync(path.join(DIR, `${id}.${ext}`))) return true;
  }
  return false;
}
