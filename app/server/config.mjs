// Muse OS instance configuration (personal values live here, outside the repo by default)
import { promises as fs, readFileSync, statfsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const DATA_DIR = process.env.MUSE_DATA_DIR
  || path.join(os.homedir(), '.local', 'share', 'muse-os');

export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

function measureFilesystem(p) {
  const s = statfsSync(p);
  return { totalBytes: Number(s.bsize) * Number(s.blocks), availableBytes: Number(s.bsize) * Number(s.bavail) };
}

export function defaultConfig() {
  const fsInfo = measureFilesystem(DATA_DIR);
  const half = Math.floor(fsInfo.totalBytes / 2);
  return {
    osName: 'Muse OS',
    version: '1.0.0',
    assistantName: process.env.MUSE_ASSISTANT_NAME || 'Muse',
    userDisplayName: process.env.MUSE_USER_NAME || 'owner',
    terminalUsername: process.env.MUSE_TERMINAL_USER || 'owner',
    locale: process.env.MUSE_LOCALE || 'en',
    terminalLocale: 'en',
    workspaceQuotaBasis: 'half-of-runtime-filesystem',
    workspaceQuotaBytes: half,
    measuredFilesystemBytes: fsInfo.totalBytes,
    measuredFilesystemPath: DATA_DIR,
    maxUploadFileMiB: 256,
    maxTextEditMiB: 2,
    hostReadOnlyMount: 'auto',
    hostReadOnlyPath: null,
    deleteMode: 'trash',
    zipExportMaxMiB: 256,
    zipExportMaxEntries: 2000,
    theme: 'auto',
    accentColor: '#006BFF',
    port: 9130,
    host: '127.0.0.1',
  };
}

let cached = null;

export async function ensureConfig() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  let raw = null;
  try { raw = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8')); } catch { raw = null; }
  const cfg = { ...defaultConfig(), ...(raw || {}) };
  if (!raw) await fs.writeFile(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  cached = cfg;
  return cfg;
}

export function getConfig() {
  if (!cached) throw new Error('config not loaded');
  return cached;
}

export function publicConfig() {
  const c = getConfig();
  return {
    osName: c.osName,
    version: c.version,
    assistantName: c.assistantName,
    userDisplayName: c.userDisplayName,
    terminalUsername: c.terminalUsername,
    locale: c.locale,
    terminalLocale: c.terminalLocale,
    workspaceQuotaBasis: c.workspaceQuotaBasis,
    workspaceQuotaBytes: c.workspaceQuotaBytes,
    measuredFilesystemBytes: c.measuredFilesystemBytes,
    maxUploadFileMiB: c.maxUploadFileMiB,
    maxTextEditMiB: c.maxTextEditMiB,
    hostReadOnlyMount: c.hostReadOnlyMount,
    hostReadOnlyPath: c.hostReadOnlyPath,
    deleteMode: c.deleteMode,
  };
}
