// Append-only audit log (writes, uploads, settings changes, rejected attempts).
// Never logs file contents or secrets.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';

const AUDIT_PATH = path.join(DATA_DIR, 'audit.ndjson');
const MAX_BYTES = 5 * 1024 * 1024;

let queue = Promise.resolve();

export function audit(entry) {
  // entry: { action, target?, result: 'ok'|'rejected', note? }
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    action: String(entry.action || '').slice(0, 80),
    target: entry.target === undefined ? null : String(entry.target).slice(0, 1024),
    result: entry.result || 'ok',
    note: entry.note === undefined ? undefined : String(entry.note).slice(0, 200),
  }) + '\n';
  queue = queue.then(async () => {
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      try {
        const st = await fs.stat(AUDIT_PATH);
        if (st.size > MAX_BYTES) await fs.rename(AUDIT_PATH, AUDIT_PATH + '.1');
      } catch { /* no file yet */ }
      await fs.appendFile(AUDIT_PATH, line, { mode: 0o600 });
    } catch (e) {
      console.error('[audit] write failed', e.message);
    }
  });
  return queue;
}

export async function readAudit(limit = 200) {
  try {
    const txt = await fs.readFile(AUDIT_PATH, 'utf8');
    const lines = txt.trim().split('\n').filter(Boolean);
    const out = [];
    for (let i = Math.max(0, lines.length - limit); i < lines.length; i++) {
      try { out.push(JSON.parse(lines[i])); } catch { /* skip corrupt line */ }
    }
    return out.reverse();
  } catch {
    return [];
  }
}
