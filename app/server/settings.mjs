// Persisted settings (server-side). Validation rejects invalid values and keeps the previous.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getConfig } from './config.mjs';
import { HttpError } from './util.mjs';
import { customExistsSync } from './wallpapers.mjs';

export const WALLPAPERS = ['cream', 'dusk', 'forest', 'sunrise', 'mono'];
export const THEMES = ['light', 'dark', 'auto'];
export const DOCK_POSITIONS = ['bottom', 'top'];

const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');

export function defaultSettings() {
  const c = getConfig();
  return {
    theme: THEMES.includes(c.theme) ? c.theme : 'auto',
    accentColor: /^#[0-9a-fA-F]{6}$/.test(c.accentColor || '') ? c.accentColor : '#006BFF',
    wallpaper: 'cream',
    fontSizeScale: 1,
    windowAnimations: true,
    dockPosition: 'bottom',
    editorVimMode: true,
    editorWordWrap: true,
    editorMinimap: false,
    editorTabSize: 2,
    terminalFontSize: 14,
    terminalChips: true,
    terminalHost: '',
  };
}

let cached = null;

export async function loadSettings() {
  try {
    const raw = JSON.parse(await fs.readFile(SETTINGS_PATH, 'utf8'));
    cached = { ...defaultSettings(), ...raw };
    if (typeof cached.wallpaper === 'string' && cached.wallpaper.startsWith('custom:') && !customExistsSync(cached.wallpaper.slice(7))) cached.wallpaper = 'cream';
  } catch {
    cached = defaultSettings();
  }
  return cached;
}

export function currentSettings() {
  if (!cached) throw new Error('settings not loaded');
  return cached;
}

export function validatePatch(patch, current) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'settings patch must be an object');
  const next = { ...current };
  const unknown = Object.keys(patch).filter((k) => !(k in next));
  if (unknown.length) throw new HttpError(400, `unknown setting: ${unknown.join(', ')}`);
  if ('theme' in patch) {
    if (!THEMES.includes(patch.theme)) throw new HttpError(400, 'theme must be light, dark or auto');
    next.theme = patch.theme;
  }
  if ('accentColor' in patch) {
    if (typeof patch.accentColor !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(patch.accentColor)) {
      throw new HttpError(400, 'accentColor must be a hex colour like #006BFF');
    }
    next.accentColor = patch.accentColor.toUpperCase();
  }
  if ('wallpaper' in patch) {
    const w = patch.wallpaper;
    const isPreset = WALLPAPERS.includes(w);
    const isCustom = typeof w === 'string' && w.startsWith('custom:') && customExistsSync(w.slice(7));
    if (!isPreset && !isCustom) throw new HttpError(400, `wallpaper must be one of: ${WALLPAPERS.join(', ')} or an uploaded custom wallpaper (custom:<id>)`);
    next.wallpaper = w;
  }
  if ('fontSizeScale' in patch) {
    const v = Number(patch.fontSizeScale);
    if (!Number.isFinite(v) || v < 0.85 || v > 1.3) throw new HttpError(400, 'fontSizeScale must be between 0.85 and 1.3');
    next.fontSizeScale = Math.round(v * 100) / 100;
  }
  if ('windowAnimations' in patch) {
    if (typeof patch.windowAnimations !== 'boolean') throw new HttpError(400, 'windowAnimations must be true or false');
    next.windowAnimations = patch.windowAnimations;
  }
  if ('dockPosition' in patch) {
    if (!DOCK_POSITIONS.includes(patch.dockPosition)) throw new HttpError(400, 'dockPosition must be bottom or top');
    next.dockPosition = patch.dockPosition;
  }
  for (const k of ['editorVimMode', 'editorWordWrap', 'editorMinimap', 'terminalChips']) {
    if (k in patch) {
      if (typeof patch[k] !== 'boolean') throw new HttpError(400, `${k} must be true or false`);
      next[k] = patch[k];
    }
  }
  if ('editorTabSize' in patch) {
    if (![2, 4, 8].includes(patch.editorTabSize)) throw new HttpError(400, 'editorTabSize must be 2, 4 or 8');
    next.editorTabSize = patch.editorTabSize;
  }
  if ('terminalFontSize' in patch) {
    const v = Number(patch.terminalFontSize);
    if (!Number.isFinite(v) || v < 10 || v > 24) throw new HttpError(400, 'terminalFontSize must be between 10 and 24');
    next.terminalFontSize = Math.round(v * 10) / 10;
  }
  if ('terminalHost' in patch) {
    const v = patch.terminalHost;
    if (typeof v !== 'string' || (v !== '' && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(v))) {
      throw new HttpError(400, 'terminalHost must be empty or 1-32 characters of lowercase letters, digits and hyphens (starting with a letter or digit)');
    }
    next.terminalHost = v;
  }
  return next;
}

// Terminal display host: terminalHost override when set, otherwise the assistant name lowercased.
// This only changes the prompt/hostname display — it does not rename the assistant or expose a host.
export function terminalHostName() {
  const s = currentSettings();
  if (typeof s.terminalHost === 'string' && s.terminalHost) return s.terminalHost;
  const c = getConfig();
  return String(c.assistantName || 'assistant').toLowerCase().replace(/\s+/g, '');
}

export async function saveSettings(next) {
  cached = next;
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = SETTINGS_PATH + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await fs.rename(tmp, SETTINGS_PATH);
  return next;
}
