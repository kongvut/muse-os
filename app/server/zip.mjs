// ZIP export (store method, streaming, exact Content-Length) + metadata-only ZIP listing.
// No external dependency; archives are written with method 0 (stored) — disclosure in About.
import { promises as fs, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { HttpError } from './util.mjs';

// ---------- CRC32 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32Update(crc, buf) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function fileCrc32(abs) {
  let crc = 0;
  await new Promise((resolve, reject) => {
    const rs = createReadStream(abs);
    rs.on('data', (chunk) => { crc = crc32Update(crc, chunk); });
    rs.on('end', resolve);
    rs.on('error', reject);
  });
  return crc;
}

function dosTime(d) {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | (Math.floor(d.getSeconds() / 2) & 0x1f),
    date: (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f),
  };
}

// ---------- collect entries ----------
/** Collect files under the requested v:/ paths (default: whole workspace). Trash is excluded. */
export async function collectEntries(store, requested, { maxEntries = 2000, maxBytes = 256 * 1024 * 1024 } = {}) {
  const rootSegsBase = [];
  const list = [];
  let totalBytes = 0;
  async function walk(abs, rel) {
    let names;
    try { names = (await fs.readdir(abs, { withFileTypes: true })).map((d) => d.name).sort(); } catch { return; }
    for (const n of names) {
      if (rel.length === 0 && n === '.muse-trash') continue;
      const childAbs = path.join(abs, n);
      let st;
      try { st = await fs.lstat(childAbs); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      const crel = [...rel, n];
      if (st.isDirectory()) { await walk(childAbs, crel); continue; }
      if (!st.isFile()) continue;
      if (list.length >= maxEntries) throw new HttpError(413, `ZIP export is limited to ${maxEntries} entries — select fewer items`);
      totalBytes += st.size;
      if (totalBytes > maxBytes) throw new HttpError(413, `ZIP export is limited to ${Math.round(maxBytes / 1048576)} MiB of content`);
      list.push({ abs: childAbs, name: crel.join('/'), size: st.size, mtime: st.mtime });
    }
  }
  const roots = (Array.isArray(requested) && requested.length) ? requested : ['v:/'];
  for (const vp of roots) {
    const segs = store.parseVPath(vp);
    const abs = store.absPath(segs);
    let st;
    try { st = await fs.lstat(abs); } catch { throw new HttpError(404, `not found: ${vp}`); }
    if (st.isSymbolicLink()) continue;
    if (segs.length && segs[0] === '.muse-trash') throw new HttpError(400, 'Trash is not part of the workspace export');
    if (st.isDirectory()) await walk(abs, segs);
    else if (st.isFile()) {
      if (list.length >= maxEntries) throw new HttpError(413, `ZIP export is limited to ${maxEntries} entries — select fewer items`);
      totalBytes += st.size;
      if (totalBytes > maxBytes) throw new HttpError(413, `ZIP export is limited to ${Math.round(maxBytes / 1048576)} MiB of content`);
      list.push({ abs, name: segs.join('/'), size: st.size, mtime: st.mtime });
    }
  }
  if (!list.length) throw new HttpError(400, 'nothing to export (no files in the selection)');
  return { entries: list, totalBytes };
}

// ---------- write streaming zip ----------
function localHeader(e) {
  const name = Buffer.from(e.name, 'utf8');
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);      // version needed
  h.writeUInt16LE(0x0800, 6);  // flag: UTF-8 names
  h.writeUInt16LE(0, 8);       // method: stored
  h.writeUInt16LE(e.dos.time, 10);
  h.writeUInt16LE(e.dos.date, 12);
  h.writeUInt32LE(e.crc >>> 0, 14);
  h.writeUInt32LE(e.size >>> 0, 18);
  h.writeUInt32LE(e.size >>> 0, 22);
  h.writeUInt16LE(name.length, 26);
  h.writeUInt16LE(0, 28);
  return { header: h, name };
}

function centralHeader(e) {
  const name = Buffer.from(e.name, 'utf8');
  const h = Buffer.alloc(46);
  h.writeUInt32LE(0x02014b50, 0);
  h.writeUInt16LE(20, 4);   // made by
  h.writeUInt16LE(20, 6);   // version needed
  h.writeUInt16LE(0x0800, 8);
  h.writeUInt16LE(0, 10);
  h.writeUInt16LE(e.dos.time, 12);
  h.writeUInt16LE(e.dos.date, 14);
  h.writeUInt32LE(e.crc >>> 0, 16);
  h.writeUInt32LE(e.size >>> 0, 20);
  h.writeUInt32LE(e.size >>> 0, 24);
  h.writeUInt16LE(name.length, 28);
  h.writeUInt16LE(0, 30); // extra
  h.writeUInt16LE(0, 32); // comment
  h.writeUInt16LE(0, 34); // disk
  h.writeUInt16LE(0, 36); // internal
  h.writeUInt32LE(0, 38); // external
  h.writeUInt32LE(e.offset >>> 0, 42);
  return { header: h, name };
}

function eocd(count, cdSize, cdOffset) {
  const b = Buffer.alloc(22);
  b.writeUInt32LE(0x06054b50, 0);
  b.writeUInt16LE(0, 4); b.writeUInt16LE(0, 6);
  b.writeUInt16LE(count, 8); b.writeUInt16LE(count, 10);
  b.writeUInt32LE(cdSize, 12);
  b.writeUInt32LE(cdOffset, 16);
  b.writeUInt16LE(0, 20);
  return b;
}

/** Prepare entries (crc, dos time, offsets) and return exact archive size. */
export async function prepareZip(entries) {
  let offset = 0;
  const prepared = [];
  for (const e of entries) {
    const crc = await fileCrc32(e.abs);
    const dos = dosTime(e.mtime);
    const nameLen = Buffer.byteLength(e.name, 'utf8');
    const item = { ...e, crc, dos, offset };
    offset += 30 + nameLen + e.size;
    prepared.push(item);
  }
  let cdSize = 0;
  for (const e of prepared) cdSize += 46 + Buffer.byteLength(e.name, 'utf8');
  const total = offset + cdSize + 22;
  return { prepared, cdOffset: offset, cdSize, total };
}

function writeBuf(res, buf) {
  return new Promise((resolve, reject) => {
    if (res.destroyed) return reject(new Error('client aborted'));
    const ok = res.write(buf);
    if (ok) resolve(); else res.once('drain', resolve);
  });
}

export async function streamZip(res, plan) {
  res.setMaxListeners(0); // one pipeline per file reuses the response
  try {
    for (const e of plan.prepared) {
      const { header, name } = localHeader(e);
      await writeBuf(res, header);
      await writeBuf(res, name);
      await pipeline(createReadStream(e.abs), res, { end: false });
    }
    for (const e of plan.prepared) {
      const { header, name } = centralHeader(e);
      await writeBuf(res, header);
      await writeBuf(res, name);
    }
    await writeBuf(res, eocd(plan.prepared.length, plan.cdSize, plan.cdOffset));
    res.end();
  } catch (e) {
    if (!res.writableEnded) { try { res.destroy(); } catch { /* ignore */ } }
  }
}

// ---------- ZIP contents listing (metadata only, no extraction) ----------
export async function listZip(abs, { maxEntries = 1000 } = {}) {
  const fh = await fs.open(abs, 'r');
  try {
    const st = await fh.stat();
    if (st.size < 22) throw new HttpError(400, 'not a ZIP archive');
    const tailLen = Math.min(st.size, 65557);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, st.size - tailLen);
    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos < 0) throw new HttpError(400, 'not a ZIP archive (no end-of-central-directory record)');
    const count = tail.readUInt16LE(eocdPos + 10);
    const cdSize = tail.readUInt32LE(eocdPos + 12);
    const cdOffset = tail.readUInt32LE(eocdPos + 16);
    if (cdSize > 16 * 1024 * 1024) throw new HttpError(413, 'ZIP central directory is too large to list');
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOffset);
    const entries = [];
    let p = 0; let truncated = false;
    while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
      if (entries.length >= maxEntries) { truncated = true; break; }
      const method = cd.readUInt16LE(p + 10);
      const dosTimeV = cd.readUInt16LE(p + 12);
      const dosDateV = cd.readUInt16LE(p + 14);
      const csize = cd.readUInt32LE(p + 20);
      const usize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8');
      const year = ((dosDateV >> 9) & 0x7f) + 1980;
      const month = (dosDateV >> 5) & 0x0f;
      const day = dosDateV & 0x1f;
      const hour = (dosTimeV >> 11) & 0x1f;
      const minute = (dosTimeV >> 5) & 0x3f;
      entries.push({
        name, method, compressedSize: csize, size: usize,
        modified: new Date(Date.UTC(year, Math.max(0, month - 1), Math.max(1, day), hour, minute)).toISOString(),
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { entries, truncated, totalEntries: count, archiveBytes: st.size };
  } finally {
    await fh.close();
  }
}
