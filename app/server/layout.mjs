// Workspace-independent desktop layout state (icon positions, pinned dock apps, window restore).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.mjs';
import { HttpError } from './util.mjs';

const LAYOUT_PATH = path.join(DATA_DIR, 'layout.json');
const KNOWN_APPS = ['files', 'settings', 'preview', 'terminal', 'editor'];
// Retired ids tolerated in old layout.json files and stale patches, then dropped on save.
const LEGACY_APPS = ['system'];
const RESTORABLE = ['files', 'terminal', 'editor'];
const MAX_WINDOWS = 16;

let cached = null;

function defaults() { return { iconPositions: {}, pinnedApps: ['files', 'settings'], windows: [] }; }

export async function loadLayout() {
  let raw = null;
  try { raw = JSON.parse(await fs.readFile(LAYOUT_PATH, 'utf8')); } catch { raw = null; }
  cached = { ...defaults(), ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) };
  if (!Array.isArray(cached.windows)) cached.windows = [];
  if (cached.iconPositions && typeof cached.iconPositions === 'object' && !Array.isArray(cached.iconPositions)) {
    for (const id of LEGACY_APPS) delete cached.iconPositions[id];
  } else {
    cached.iconPositions = {};
  }
  if (Array.isArray(cached.pinnedApps)) cached.pinnedApps = cached.pinnedApps.filter((id) => !LEGACY_APPS.includes(id));
  else cached.pinnedApps = defaults().pinnedApps;
  cached.windows = cached.windows.filter((w) => !(w && typeof w === 'object' && LEGACY_APPS.includes(w.appId)));
  return cached;
}

export function currentLayout() {
  if (!cached) throw new Error('layout not loaded');
  return cached;
}

function num(v) { return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined; }

function cleanWindowState(appId, state) {
  if (state === undefined) return {};
  if (typeof state !== 'object' || state === null || Array.isArray(state)) throw new HttpError(400, 'window state must be an object');
  const out = {};
  if (appId === 'files') {
    if (typeof state.path === 'string' && state.path.startsWith('v:/') && state.path.length <= 512) out.path = state.path;
    if (state.view === 'grid' || state.view === 'list') out.view = state.view;
    if (['name', 'size', 'type', 'modified'].includes(state.sort)) out.sort = state.sort;
    if (state.order === 'asc' || state.order === 'desc') out.order = state.order;
  } else if (appId === 'terminal') {
    if (typeof state.sessionId === 'string' && /^[a-z0-9]{1,12}$/.test(state.sessionId)) out.sessionId = state.sessionId;
  } else if (appId === 'editor') {
    if (Array.isArray(state.tabs)) {
      out.tabs = state.tabs.filter((p) => typeof p === 'string' && p.startsWith('v:/') && p.length <= 512).slice(0, MAX_WINDOWS);
    }
    if (typeof state.active === 'string' && state.active.startsWith('v:/')) out.active = state.active;
  }
  return out;
}

export function validateLayoutPatch(patch, current) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'layout patch must be an object');
  const cleanPositions = { ...current.iconPositions };
  for (const id of LEGACY_APPS) delete cleanPositions[id];
  const next = {
    ...current,
    iconPositions: cleanPositions,
    pinnedApps: [...current.pinnedApps].filter((id) => !LEGACY_APPS.includes(id)),
    windows: [...(current.windows || [])].filter((w) => !(w && typeof w === 'object' && LEGACY_APPS.includes(w.appId))),
  };
  if ('iconPositions' in patch) {
    if (typeof patch.iconPositions !== 'object' || patch.iconPositions === null || Array.isArray(patch.iconPositions)) {
      throw new HttpError(400, 'iconPositions must be an object');
    }
    for (const [app, pos] of Object.entries(patch.iconPositions)) {
      if (LEGACY_APPS.includes(app)) continue;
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
      if (LEGACY_APPS.includes(id)) continue;
      if (!KNOWN_APPS.includes(id)) throw new HttpError(400, `unknown app: ${id}`);
      if (seen.has(id)) continue;
      seen.add(id); out.push(id);
    }
    next.pinnedApps = out;
  }
  if ('windows' in patch) {
    if (!Array.isArray(patch.windows)) throw new HttpError(400, 'windows must be an array');
    const out = [];
    for (const w of patch.windows) {
      if (typeof w !== 'object' || w === null) throw new HttpError(400, 'window entry must be an object');
      if (LEGACY_APPS.includes(w.appId)) continue;
      if (!RESTORABLE.includes(w.appId)) throw new HttpError(400, `app is not restorable: ${w.appId}`);
      const entry = { appId: w.appId, state: cleanWindowState(w.appId, w.state) };
      for (const k of ['x', 'y', 'w', 'h']) { const n = num(w[k]); if (n !== undefined) entry[k] = n; }
      out.push(entry);
    }
    if (out.length > MAX_WINDOWS) throw new HttpError(400, `too many windows (max ${MAX_WINDOWS})`);
    next.windows = out;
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
