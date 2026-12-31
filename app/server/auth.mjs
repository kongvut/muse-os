// Owner-only access gate. The owner passphrase is generated on the host at first
// boot and stored only as a scrypt hash; the plaintext copy lives in
// DATA_DIR/owner-passphrase.txt (mode 600) for the owner to read on the host.
import { promises as fs, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './config.mjs';

const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const PASSPHRASE_PATH = path.join(DATA_DIR, 'owner-passphrase.txt');
const COOKIE = 'muse_sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const sessions = new Map(); // token -> { created, lastSeen }
const loginFailures = new Map(); // ip -> { count, until }

function hashPassphrase(passphrase, saltHex) {
  return crypto.scryptSync(passphrase.normalize('NFKC'), Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

export async function ensureAuth() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    readFileSync(AUTH_PATH, 'utf8');
    return;
  } catch { /* first boot */ }
  const passphrase = crypto.randomBytes(15).toString('base64url'); // 20 chars
  const saltHex = crypto.randomBytes(16).toString('hex');
  const rec = { algo: 'scrypt', salt: saltHex, hash: hashPassphrase(passphrase, saltHex), created: new Date().toISOString() };
  writeFileSync(AUTH_PATH, JSON.stringify(rec, null, 2), { mode: 0o600 });
  writeFileSync(PASSPHRASE_PATH, passphrase + '\n', { mode: 0o600 });
  chmodSync(PASSPHRASE_PATH, 0o600);
  console.log(`[auth] owner passphrase generated → ${PASSPHRASE_PATH}`);
}

function verifyPassphrase(input) {
  try {
    const rec = JSON.parse(readFileSync(AUTH_PATH, 'utf8'));
    const got = Buffer.from(hashPassphrase(String(input ?? ''), rec.salt), 'hex');
    const want = Buffer.from(rec.hash, 'hex');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

export function loginRateLimited(ip) {
  const rec = loginFailures.get(ip);
  if (!rec) return false;
  if (rec.until && rec.until > Date.now()) return true;
  if (rec.until && rec.until <= Date.now()) loginFailures.delete(ip);
  return false;
}

export function noteLoginFailure(ip) {
  const rec = loginFailures.get(ip) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= 5) { rec.until = Date.now() + 60_000; rec.count = 0; }
  loginFailures.set(ip, rec);
}

export function clearLoginFailures(ip) { loginFailures.delete(ip); }

export function attemptLogin(ip, passphrase) {
  if (loginRateLimited(ip)) return { ok: false, rateLimited: true };
  const ok = verifyPassphrase(passphrase);
  if (!ok) { noteLoginFailure(ip); return { ok: false }; }
  clearLoginFailures(ip);
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { created: Date.now(), lastSeen: Date.now() });
  return { ok: true, token };
}

export function logout(token) { sessions.delete(token); }

export function sessionForToken(token) {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (Date.now() - s.created > SESSION_TTL_MS) { sessions.delete(token); return null; }
  s.lastSeen = Date.now();
  return s;
}

export function cookieName() { return COOKIE; }

export function loginCookie(token) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

// Test helper: set a passphrase directly (host-side CLI/test only).
export async function setPassphrase(passphrase) {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const rec = { algo: 'scrypt', salt: saltHex, hash: hashPassphrase(passphrase, saltHex), created: new Date().toISOString() };
  await fs.mkdir(DATA_DIR, { recursive: true });
  writeFileSync(AUTH_PATH, JSON.stringify(rec, null, 2), { mode: 0o600 });
}
