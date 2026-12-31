// Chunked uploads with blocklist, content sniffing, quota and atomic commit.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, getConfig } from './config.mjs';
import { HttpError } from './util.mjs';
import { checkUploadTarget, commitUploadPart, usedBytes, validateName } from './store.mjs';

const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const EXPIRY_MS = 60 * 60 * 1000; // 1h
const MAX_CHUNK = 8 * 1024 * 1024;

const blockedExt = new Set([
  'exe', 'msi', 'com', 'scr', 'pif', 'cpl', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'wsf', 'wsh',
  'jar', 'sh', 'bash', 'zsh', 'ksh', 'fish', 'csh', 'tcsh', 'run', 'appimage',
  'pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'ppk',
]);
const blockedNames = [
  /^\.env(\..*)?$/i, /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, /^\.netrc$/i,
  /^\.git-credentials$/i, /^\.pypirc$/i, /^\.npmrc$/i, /^credentials(\.json)?$/i,
  /^.*\.kdbx$/i,
];

/** Returns a reason string if the file name is refused, else null. */
export function blockedNameReason(name) {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  if (ext && blockedExt.has(ext)) return `blocked file type (.${ext})`;
  for (const re of blockedNames) if (re.test(name)) return 'credential or secret file';
  return null;
}

/** Returns a reason string if content looks executable/secret, else null. */
export function sniffReason(buf) {
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) return 'disguised Windows executable (MZ header)';
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return 'disguised ELF executable';
  if (buf.length >= 4) {
    const le = buf.readUInt32LE(0); const be = buf.readUInt32BE(0);
    if ([0xfeedface, 0xfeedfacf].includes(be) || [0xfeedface, 0xfeedfacf, 0xcafebabe].includes(le)) return 'disguised Mach-O executable';
  }
  if (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21) return 'script file (shebang)';
  const txt = buf.toString('utf8');
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(txt)) return 'private key material';
  return null;
}

const uploads = new Map(); // id -> { dir, name, size, mode, received, created }

function metaFile(id) { return path.join(UPLOADS_DIR, id + '.json'); }
function partFile(id) { return path.join(UPLOADS_DIR, id + '.part'); }

async function persistMeta(id) {
  const m = uploads.get(id);
  if (!m) return;
  await fs.writeFile(metaFile(id), JSON.stringify(m), { mode: 0o600 });
}

export async function initUploads() {
  await fs.mkdir(UPLOADS_DIR, { recursive: true, mode: 0o700 });
  await sweepExpired();
  // reload metas (interrupted uploads keep their reservation until they expire)
  try {
    const names = await fs.readdir(UPLOADS_DIR);
    for (const n of names) {
      if (!n.endsWith('.json')) continue;
      try {
        const m = JSON.parse(await fs.readFile(path.join(UPLOADS_DIR, n), 'utf8'));
        const id = n.slice(0, -5);
        uploads.set(id, m);
      } catch { /* ignore */ }
    }
  } catch { /* empty */ }
}

export async function sweepExpired() {
  const now = Date.now();
  for (const [id, m] of [...uploads]) {
    if (now - m.created > EXPIRY_MS) {
      uploads.delete(id);
      await fs.rm(partFile(id), { force: true });
      await fs.rm(metaFile(id), { force: true });
    }
  }
}

export function reservedBytes() {
  let total = 0;
  for (const m of uploads.values()) total += Math.max(0, m.size - m.received);
  return total;
}

export async function beginUpload({ dir, name, size, mode }) {
  const cfg = getConfig();
  const rawName = String(name == null ? '' : name);
  const reason = blockedNameReason(rawName.trim());
  if (reason) throw new HttpError(415, `refused: ${reason}`, { refused: true, name: rawName, reason });
  const cleanName = validateName(name);
  const sz = Number(size);
  if (!Number.isInteger(sz) || sz < 0) throw new HttpError(400, 'size must be a non-negative integer');
  const limit = cfg.maxUploadFileMiB * 1024 * 1024;
  if (sz > limit) {
    throw new HttpError(413, `refused: larger than the ${cfg.maxUploadFileMiB} MiB single-file limit`, { refused: true, name: cleanName, reason: `exceeds ${cfg.maxUploadFileMiB} MiB limit` });
  }
  if (mode && !['keep-both', 'replace', 'cancel'].includes(mode)) throw new HttpError(400, 'mode must be keep-both, replace or cancel');

  const used = await usedBytes();
  const quota = cfg.workspaceQuotaBytes;
  if (used + reservedBytes() + sz > quota) {
    throw new HttpError(413, 'refused: not enough workspace quota', {
      refused: true, name: cleanName,
      reason: `quota exceeded (needs ${sz} bytes, ${quota - used - reservedBytes()} free)`,
    });
  }
  // pre-flight collision check (before any bytes move)
  const col = await checkUploadTarget(dir, cleanName, mode);
  if (col.conflict) throw new HttpError(409, 'name collision', { conflict: col.conflict, name: cleanName });
  if (col.cancelled) throw new HttpError(409, 'cancelled', { cancelled: true });

  const id = crypto.randomBytes(12).toString('hex');
  uploads.set(id, { dir, name: cleanName, size: sz, mode: mode || null, received: 0, created: Date.now() });
  await fs.writeFile(partFile(id), Buffer.alloc(0), { mode: 0o600 });
  await persistMeta(id);
  return { uploadId: id, chunkSize: 4 * 1024 * 1024 };
}

export async function writeChunk(id, offset, buf) {
  const m = uploads.get(id);
  if (!m) throw new HttpError(404, 'unknown upload');
  const off = Number(offset);
  if (!Number.isInteger(off) || off !== m.received) throw new HttpError(409, 'chunk offset mismatch', { expectedOffset: m.received });
  if (buf.length > MAX_CHUNK) throw new HttpError(413, 'chunk too large');
  if (m.received + buf.length > m.size) throw new HttpError(413, 'chunk exceeds declared size');
  await fs.appendFile(partFile(id), buf);
  m.received += buf.length;
  await persistMeta(id);
  return { received: m.received, size: m.size };
}

export async function completeUpload(id) {
  const m = uploads.get(id);
  if (!m) throw new HttpError(404, 'unknown upload');
  if (m.received !== m.size) throw new HttpError(409, 'upload incomplete', { received: m.received, size: m.size });
  // content sniff
  const fh = await fs.open(partFile(id), 'r');
  const head = Buffer.alloc(Math.min(4096, m.size));
  await fh.read(head, 0, head.length, 0);
  await fh.close();
  const bad = sniffReason(head);
  if (bad) {
    uploads.delete(id);
    await fs.rm(partFile(id), { force: true });
    await fs.rm(metaFile(id), { force: true });
    throw new HttpError(415, `refused: ${bad}`, { refused: true, name: m.name, reason: bad });
  }
  // re-check quota before commit
  const cfg = getConfig();
  const used = await usedBytes();
  const others = reservedBytes() - Math.max(0, m.size - m.received);
  if (used + others + m.size > cfg.workspaceQuotaBytes) {
    uploads.delete(id);
    await fs.rm(partFile(id), { force: true });
    await fs.rm(metaFile(id), { force: true });
    throw new HttpError(413, 'refused: not enough workspace quota', { refused: true, name: m.name, reason: 'quota exceeded' });
  }
  const result = await commitUploadPart(partFile(id), m.dir, m.name, m.mode);
  if (result.conflict) throw new HttpError(409, 'name collision', { conflict: result.conflict, uploadId: id });
  if (result.cancelled) {
    uploads.delete(id);
    await fs.rm(partFile(id), { force: true });
    await fs.rm(metaFile(id), { force: true });
    return { cancelled: true };
  }
  uploads.delete(id);
  await fs.rm(metaFile(id), { force: true });
  return { entry: result };
}

export async function abortUpload(id) {
  if (!uploads.has(id)) return { ok: true };
  uploads.delete(id);
  await fs.rm(partFile(id), { force: true });
  await fs.rm(metaFile(id), { force: true });
  return { ok: true };
}
