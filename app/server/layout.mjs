// Workspace-independent desktop layout state (icon positions, pinned dock apps).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';
import { HttpError } from './util.mjs';

const LAYOUT_PATH = path.join(DATA_DIR, 'layout.json');
const KNOWN_APPS = ['files', 'settings', 'preview'];

let cached = null;

function defaults() { return { iconPositions: {}, pinnedApps: ['files', 'settings'] }; }

export async function loadLayout() {
  try {
    const raw = JSON.parse(await fs.readFile(LAYOUT_PATH, 'utf8'));
    cached = { ...defaults(), ...raw };
  } catch {
    cached = defaults();
  }
  return cached;
}

export function currentLayout() {
  if (!cached) throw new Error('layout not loaded');
  return cached;
}

export function validateLayoutPatch(patch, current) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'layout patch must be an object');
  const next = { ...current, iconPositions: { ...current.iconPositions }, pinnedApps: [...current.pinnedApps] };
  if ('iconPositions' in patch) {
    if (typeof patch.iconPositions !== 'object' || patch.iconPositions === null || Array.isArray(patch.iconPositions)) {
      throw new HttpError(400, 'iconPositions must be an object');
    }
    for (const [app, pos] of Object.entries(patch.iconPositions)) {
      if (!KNOWN_APPS.includes(app)) throw new HttpError(400, `unknown app: ${app}`);
      if (typeof pos !== 'object' || pos === null) throw new HttpError(400, 'position must be {x, y}');
      const x = Number(pos.x); const y = Number(pos.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new HttpError(400, 'position must be numeric');
      next.iconPositions[app] = { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) };
    }
  }
  if ('pinnedApps' in patch) {
    if (!Array.isArray(patch.pinnedApps)) throw new HttpError(400, 'pinnedApps must be an array');
    const seen = new Set();
    const out = [];
    for (const id of patch.pinnedApps) {
      if (!KNOWN_APPS.includes(id)) throw new HttpError(400, `unknown app: ${id}`);
      if (seen.has(id)) continue;
      seen.add(id); out.push(id);
    }
    next.pinnedApps = out;
  }
  return next;
}

export async function saveLayout(next) {
  cached = next;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = LAYOUT_PATH + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await fs.rename(tmp, LAYOUT_PATH);
  return next;
}
