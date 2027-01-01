// About / version payload: small, deterministic and honest. Owner-gated by the caller.
// Never includes secrets, instance paths or environment values; plain text only (no URLs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHANGELOG_PATH = path.join(HERE, '..', '..', 'docs', 'CHANGELOG.md');
export const GUIDE_VERSION = '1.0.0';
// Server process start (not host boot) — startedAt and uptimeSec share this origin.
const STARTED_AT_MS = Date.now() - Math.round(process.uptime() * 1000);

const LICENCES = [
  { name: 'Muse OS', licence: 'MIT' },
  { name: 'Monaco Editor', licence: 'MIT' },
  { name: 'monaco-vim', licence: 'MIT' },
  // No bundled font licence text ships in app/web/assets/fonts, so do not claim one.
  { name: 'Geist & Geist Mono (fonts)', licence: 'see upstream font licence' },
];

const DISCLOSURES = [
  'Muse OS is a standalone desktop-style Muse Space in the browser — not a real OS, not SSH and not a shell; the Terminal is an allowlisted English-only command set.',
  'host:/ is unavailable: this runtime exposes no host filesystem location (host disk is reported as Not available; workspace quota, runtime disk and host disk are separate figures).',
  'ZIP export is stored (method 0, no compression): archive size equals the sum of file sizes, capped by the disclosed entry and byte limits.',
  'The Editor opens one tab per file path; unsaved drafts are recoverable but labelled as drafts and never restored as saved files.',
  'Markdown preview is a subset renderer (headings, emphasis/strikethrough, inline and fenced code, flat lists, blockquotes, links, rules); raw HTML is escaped, tables are not rendered and images show placeholders (never loaded).',
  'Editor workers (editor, ts, json, css, html) are bundled locally as same-origin module files — no CDN and no importScripts worker bootstrap.',
  'Layout restore covers saved Files, Terminal and Editor windows only; window geometry restore is desktop-only (phones open apps full-screen).',
  'Trash is counted toward the workspace quota; rm/rmdir move items to Trash and they can be restored from Files → Trash.',
];

// docs/CHANGELOG.md is served by /api/about, so it must stay plain text + backticks only
// (no URLs/links; markdown backticks are stripped). Parsed once per process.
function parseChangelog() {
  let text = '';
  try { text = readFileSync(CHANGELOG_PATH, 'utf8'); } catch { return []; }
  const entries = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      cur = { version: line.slice(3).trim(), items: [] };
      entries.push(cur);
    } else if (cur && line.startsWith('- ')) {
      cur.items.push(line.slice(2).trim().replace(/`/g, ''));
    }
  }
  return entries.filter((e) => e.items.length);
}

const CHANGELOG = parseChangelog();

export function buildAbout() {
  const c = getConfig();
  return {
    osName: c.osName,
    version: c.version,
    guideVersion: GUIDE_VERSION,
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    startedAt: new Date(STARTED_AT_MS).toISOString(),
    uptimeSec: Math.max(0, Math.floor((Date.now() - STARTED_AT_MS) / 1000)),
    limits: {
      maxUploadFileMiB: c.maxUploadFileMiB,
      maxTextEditMiB: c.maxTextEditMiB,
      zipExportMaxMiB: c.zipExportMaxMiB,
      zipExportMaxEntries: c.zipExportMaxEntries,
    },
    quotaBasis: c.workspaceQuotaBasis,
    licences: LICENCES,
    disclosures: DISCLOSURES,
    changelog: CHANGELOG,
  };
}
