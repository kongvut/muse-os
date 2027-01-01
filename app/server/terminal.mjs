// Terminal (English-only): tokenised, allowlisted command interpreter.
// NO string is ever passed to a shell. Every command maps to a pre-implemented
// operation over the virtual workspace (v:/). Sessions keep their own cwd + history.
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { DATA_DIR, getConfig } from './config.mjs';
import { terminalHostName } from './settings.mjs';
import { GUIDE_VERSION } from './about.mjs';
import { HttpError } from './util.mjs';
import * as store from './store.mjs';
import { status as readStatus } from './status.mjs';

const SESSIONS_PATH = path.join(DATA_DIR, 'terminal.json');
const MAX_SESSIONS = 8;
const HISTORY_CAP = 200;
const OUT_CAP = 64 * 1024;
const CAT_LINES = 500;
const WALK_CAP = 500;
const TREE_DEPTH = 5;

export class TermError extends Error {}
const fail = (msg) => { throw new TermError(msg); };

// ---------------- sessions ----------------

let db = null;
let chain = Promise.resolve();

export async function loadTerminal() {
  try {
    const raw = JSON.parse(await fs.readFile(SESSIONS_PATH, 'utf8'));
    const sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
    const maxId = Math.max(0, ...sessions.map((s) => Number(String(s.id).replace(/^t/, '')) || 0));
    db = { sessions, seq: Math.max(Number(raw.seq) || 0, maxId) };
  } catch {
    db = { sessions: [], seq: 0 };
  }
  return db;
}

function persist() {
  chain = chain.then(async () => {
    const tmp = SESSIONS_PATH + '.tmp';
    await fs.writeFile(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
    await fs.rename(tmp, SESSIONS_PATH);
  }).catch(() => {});
  return chain;
}

function newId() {
  // Monotonic (persisted seq): never reuse a closed id, so a stale window/layout entry can't alias a new session.
  db.seq = Math.max(Number(db.seq) || 0, 0) + 1;
  return `t${db.seq}`;
}

export function listSessions() {
  return db.sessions.map((s) => ({ id: s.id, cwd: s.cwd, history: s.history.slice(), created: s.created, prompt: promptFor(s) }));
}

export async function createSession() {
  if (db.sessions.length >= MAX_SESSIONS) {
    throw new HttpError(409, `terminal session limit reached (${MAX_SESSIONS}) — close a session first`);
  }
  const s = { id: newId(), cwd: 'v:/', history: [], created: new Date().toISOString() };
  db.sessions.push(s);
  await persist();
  return { id: s.id, cwd: s.cwd, history: [], created: s.created, prompt: promptFor(s) };
}

export async function closeSession(id) {
  const i = db.sessions.findIndex((x) => x.id === id);
  if (i >= 0) { db.sessions.splice(i, 1); await persist(); }
  return { ok: true };
}

function getSession(id) {
  const s = db.sessions.find((x) => x.id === id);
  if (!s) throw new HttpError(404, 'terminal session not found');
  return s;
}

// ---------------- prompt ----------------

export function promptFor(session) {
  const cfg = getConfig();
  return `${cfg.terminalUsername}@${terminalHostName()}:${session.cwd}$ `;
}

// ---------------- tokenizer ----------------

const BAD_CHARS = {
  ';': 'command chaining (;)', '|': 'pipes (|)', '&': 'background or && chaining (&)',
  '<': 'redirection (<)', '>': 'redirection (>)', '`': 'command substitution (`)',
  '$': 'environment expansion ($)', '(': 'subshells ( )', ')': 'subshells ( )',
  '*': 'wildcards (*)', '?': 'wildcards (?)', '[': 'wildcards ([ ])', ']': 'wildcards ([ ])',
  '{': 'brace expansion ({ })', '}': 'brace expansion ({ })', '\n': 'newlines',
};

function tokenize(line) {
  const tokens = [];
  let cur = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" || ch === '"') {
      // quoted segment (no expansions inside, like a shell: quotes keep text literal)
      if (cur === null) cur = '';
      i += 1;
      let closed = false;
      for (; i < line.length; i++) {
        if (line[i] === ch) { closed = true; break; }
        cur += line[i];
      }
      if (!closed) fail(`unterminated ${ch === "'" ? 'single' : 'double'} quote — this terminal does not run a shell; balance your quotes`);
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (cur !== null) { tokens.push(cur); cur = null; }
      continue;
    }
    if (ch === '\\') {
      if (i + 1 < line.length) { if (cur === null) cur = ''; cur += line[++i]; } else fail('trailing backslash — nothing to escape');
      continue;
    }
    if (BAD_CHARS[ch]) {
      fail(`'${ch}' is not supported: ${BAD_CHARS[ch]} is not allowed. This terminal runs one allowlisted command at a time (no chaining, pipes, redirection, wildcards, or expansions) — use the Files app or edit a script file instead.`);
    }
    if (cur === null) cur = '';
    cur += ch;
  }
  if (cur !== null) tokens.push(cur);
  return tokens;
}

// ---------------- path helpers ----------------

function resolveVPath(cwd, arg, cmd) {
  if (arg === undefined || arg === '') return cwd;
  if (arg.startsWith('host:')) fail(`${cmd}: host:/ is not available in this runtime (the space exposes no host directory)`);
  let base, rel;
  if (arg.startsWith('v:/')) { base = []; rel = arg.slice(3); }
  else if (arg === 'v:') { base = []; rel = ''; }
  else if (arg.startsWith('/')) { base = []; rel = arg.slice(1); }
  else { base = store.parseVPath(cwd); rel = arg; }
  const out = base.slice();
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (!out.length) fail(`${cmd}: '${arg}': path escapes the workspace root (v:/)`);
      out.pop();
      continue;
    }
    out.push(part);
  }
  return store.vpathOf(out);
}

async function lstatAbs(abs) {
  try { return await fs.lstat(abs); } catch { return null; }
}

async function statOrNull(vpath) {
  try { return await store.statEntry(vpath); } catch { return null; }
}

function absOf(vpath) { return store.absPath(store.parseVPath(vpath)); }

function baseName(vpath) {
  const segs = store.parseVPath(vpath);
  return segs.length ? segs[segs.length - 1] : '/';
}

function dispPath(cwd, abs) {
  // show paths the way the user typed them: relative when inside cwd
  if (abs === cwd) return '.';
  if (cwd === 'v:/') return abs === 'v:/' ? '/' : abs.slice(3);
  const prefix = cwd.endsWith('/') ? cwd : cwd + '/';
  if (abs.startsWith(prefix)) return abs.slice(prefix.length);
  return abs;
}

// ---------------- formatting ----------------

function bSize(n) {
  if (n < 1024) return String(n);
  const units = ['K', 'M', 'G', 'T', 'P'];
  let v = n / 1024; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}${units[i]}`;
}

function bytesLabel(n) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let v = Number(n) || 0; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toFixed(v < 10 ? 2 : 1)} ${units[i]}`;
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');

function gnuDate(d) {
  const tzMin = -d.getTimezoneOffset();
  const sign = tzMin >= 0 ? '+' : '-';
  const tz = `${sign}${p2(Math.floor(Math.abs(tzMin) / 60))}${p2(Math.abs(tzMin) % 60)}`;
  return `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${String(d.getDate()).padStart(2, ' ')} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${tz} ${d.getFullYear()}`;
}

function lsDate(d) {
  const now = new Date();
  const sixMonths = 182 * 24 * 3600 * 1000;
  if (Math.abs(now - d) < sixMonths) return `${MON[d.getMonth()]} ${String(d.getDate()).padStart(2, ' ')} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  return `${MON[d.getMonth()]} ${String(d.getDate()).padStart(2, ' ')}  ${d.getFullYear()}`;
}

function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(sec));
  const days = Math.floor(sec / 86400);
  sec -= days * 86400;
  const h = Math.floor(sec / 3600); sec -= h * 3600;
  const m = Math.floor(sec / 60); sec -= m * 60;
  let s = `${h}:${p2(m)}:${p2(sec)}`;
  if (days === 1) return `1 day, ${s}`;
  if (days > 1) return `${days} days, ${s}`;
  return s;
}

const BLUE = '\x1b[34m';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const BBLUE = '\x1b[94m';
const PEACH = '\x1b[33m';

// ---------------- fastfetch (original Muse emblem + honest system summary) ----------------

// Original block "M" with a peach dot (the Muse emblem) — 18 visible columns in wide mode.
const WIDE_M = [
  '███████████████',
  '██████   ██████',
  '███████ ███████',
  '███ ███████ ███',
  '███  █████  ███',
  '███   ███   ███',
  '███         ███',
];
const SMALL_M = [
  '█████████',
  '████ ████',
  '███ █ ███',
  '███   ███',
  '███   ███',
];

function wideEmblem() {
  return WIDE_M.map((row, i) => {
    const body = `${i === 0 ? BOLD + BBLUE : BLUE}${row}${RESET}`;
    return i === 0 ? ` ${body} ${BOLD}${PEACH}●${RESET}` : ` ${body}  `;
  });
}

function smallEmblem() {
  return SMALL_M.map((row, i) => {
    const body = `${i === 0 ? BOLD + BBLUE : BLUE}${row}${RESET}`;
    return i === 0 ? ` ${body} ${BOLD}${PEACH}●${RESET}` : ` ${body}`;
  });
}

function wrapWords(text, width) {
  width = Math.max(4, Math.floor(width));
  const out = [];
  let line = '';
  for (let word of String(text).split(/\s+/).filter(Boolean)) {
    if (word.length > width) {
      if (line) { out.push(line); line = ''; }
      let rest = word;
      while (rest.length > width) {
        let cut = Math.max(rest.lastIndexOf('-', width - 1), rest.lastIndexOf('/', width - 1));
        if (cut <= 0) cut = width - 1;
        out.push(rest.slice(0, cut + 1));
        rest = rest.slice(cut + 1);
      }
      if (rest) line = rest;
      continue;
    }
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ' ' + word;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

function renderFastfetch(rows, cols) {
  cols = Math.max(20, Math.min(200, Math.floor(Number(cols) || 80)));
  const labelW = Math.max(...rows.map(([k]) => k.length));
  const label = (k) => `${BOLD}${BLUE}${k.padEnd(labelW)}${RESET}`;
  if (cols >= 64) {
    const embW = 18;
    const gap = 2;
    const valueW = Math.max(4, cols - embW - gap - labelW - 2);
    const info = [];
    for (const [k, v] of rows) {
      const chunks = wrapWords(v, valueW);
      info.push(`${label(k)}  ${chunks[0]}`);
      for (let i = 1; i < chunks.length; i++) info.push(`${' '.repeat(labelW + 2)}${chunks[i]}`);
    }
    const emb = wideEmblem();
    const height = Math.max(emb.length, info.length);
    const lines = [];
    for (let i = 0; i < height; i++) {
      const left = i < emb.length ? emb[i] : ' '.repeat(embW);
      const right = i < info.length ? info[i] : '';
      lines.push((left + ' '.repeat(gap) + right).replace(/ +$/, ''));
    }
    return lines.join('\n');
  }
  // Narrow (mobile) layout: shrunk emblem stacked above wrapped info lines (no side-by-side wrap mess).
  const valueW = Math.max(4, cols - labelW - 2);
  const emb = smallEmblem();
  const embVisible = 12;
  const pad = ' '.repeat(Math.max(0, Math.floor((cols - embVisible) / 2)));
  const lines = emb.map((ln) => pad + ln);
  lines.push('');
  for (const [k, v] of rows) {
    const chunks = wrapWords(v, valueW);
    lines.push(`${label(k)}  ${chunks[0]}`.replace(/ +$/, ''));
    for (let i = 1; i < chunks.length; i++) lines.push(`${' '.repeat(labelW + 2)}${chunks[i]}`);
  }
  return lines.join('\n');
}

// ---------------- command table ----------------

const MUTATING = new Set(['mkdir', 'touch', 'cp', 'mv', 'rm', 'rmdir']);

const HELP = [
  ['help [command]', 'Show this help, or details for one command'],
  ['man [command]', 'Display a command description (same as help <command>)'],
  ['whoami', 'Print the terminal user name'],
  ['hostname', 'Print the terminal host name (terminalHost or assistant name)'],
  ['date', 'Print the current date and time'],
  ['uptime', 'Tell how long the space has been running'],
  ['status', 'Aligned system report (same numbers as System)'],
  ['fastfetch', 'Show a Muse OS system summary with the Muse emblem'],
  ['df [-h]', 'Report workspace quota and runtime filesystem space'],
  ['free [-h]', 'Report memory and swap usage'],
  ['quota', 'Show workspace quota and its basis'],
  ['clear', 'Clear the terminal screen'],
  ['history', 'Show command history for this session'],
  ['echo [text...]', 'Display text'],
  ['pwd', 'Print the current directory'],
  ['ls [-l -a -F -h] [path...]', 'List directory contents'],
  ['cd [path]', 'Change directory'],
  ['cat file...', 'Print file contents (up to 500 lines)'],
  ['head [-n N] file', 'Print the first lines of a file'],
  ['tail [-n N] file', 'Print the last lines of a file'],
  ['grep [-n -i] pattern file...', 'Search text files for a pattern'],
  ['wc [-l -w -c] file...', 'Count lines, words and bytes'],
  ['tree [path]', 'Print the folder tree (depth 5)'],
  ['find [path] [-name pattern]', 'List entries below a path (up to 500)'],
  ['mkdir [-p] dir...', 'Create folders'],
  ['touch file...', 'Create empty files or update timestamps'],
  ['cp [-r] source... dest', 'Copy files (-r for folders)'],
  ['mv source... dest', 'Move or rename items'],
  ['rm [-r] path...', 'Move items to the Trash'],
  ['rmdir path...', 'Remove empty folders (moves to Trash)'],
  ['open file', 'Open a file in Preview'],
  ['edit file | vim file', 'Open a file in the Editor'],
];
const HELP_MAP = new Map(HELP.map(([u, d]) => [u.split(' ')[0], { usage: u, desc: d }]));

function splitFlags(args, spec, cmd = '') {
  const cpre = cmd ? `${cmd}: ` : '';
  // spec: string of bool flag letters (e.g. 'laFh') plus optional value flags via object
  const flags = {};
  const rest = [];
  const valueFlags = new Set(spec.valueFlags ? spec.valueFlags.split('') : []);
  const boolFlags = new Set((spec.boolFlags || '').split('').filter(Boolean));
  let stop = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (stop || !a.startsWith('-') || a === '-') { rest.push(a); continue; }
    if (a === '--') { stop = true; continue; }
    const body = a.slice(1);
    for (let j = 0; j < body.length; j++) {
      const c = body[j];
      if (valueFlags.has(c)) {
        const v = body.slice(j + 1) || args[++i];
        if (v === undefined) fail(`${cpre}option requires an argument -- '${c}'`);
        flags[c] = v;
        break;
      }
      if (boolFlags.has(c)) flags[c] = true;
      else fail(`${cpre}invalid option -- '${c}'`);
    }
  }
  return { flags, rest };
}

const handlers = {
  'help': (ctx) => {
    const [topic] = ctx.rest;
    if (topic) {
      const h = HELP_MAP.get(topic);
      if (!h) fail(`help: no help topics match '${topic}'`);
      return `NAME\n    ${topic} - ${h.desc}\n\nUSAGE\n    ${h.usage}\n\nThis terminal is a simulated, allowlisted interpreter over the virtual\nworkspace (v:/). It never passes text to a real shell.`;
    }
    const w = Math.max(...HELP.map(([u]) => u.split(' ')[0].length));
    return 'This terminal is English-only and runs allowlisted commands only.\n\n' + HELP.map(([u, d]) => `  ${u.split(' ')[0].padEnd(w + 2)}${d}`).join('\n') + '\n\nUse \'help <command>\' for usage of one command.';
  },
  'man': (ctx) => handlers.help(ctx),
  'whoami': () => getConfig().terminalUsername,
  'hostname': () => terminalHostName(),
  'date': () => gnuDate(new Date()),
  'uptime': async () => {
    const st = await readStatus();
    const now = new Date();
    const l = st.cpu.load || [0, 0, 0];
    return ` ${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())} up ${fmtDuration(st.uptimeSec)},  load average: ${l.map((x) => x.toFixed(2)).join(', ')}`;
  },
  'status': async () => {
    const st = await readStatus();
    const cfg = getConfig();
    const m = st.mem;
    const used = st.storage.usedBytes;
    const quota = st.storage.quotaBytes;
    const pct = quota ? ((used / quota) * 100).toFixed(2) : '0.00';
    const fsInfo = st.storage.runtimeFs;
    const rows = [
      ['host', `${terminalHostName()} (${cfg.osName} ${cfg.version})`],
      ['platform', `${process.platform} ${process.arch}`],
      ['uptime', fmtDuration(st.uptimeSec)],
      ['load average', `${(st.cpu.load || []).map((x) => x.toFixed(2)).join(', ')} (${st.cpu.cores} cores)`],
      ['cpu', st.cpu.percent === null || st.cpu.percent === undefined ? 'Not available yet (needs a second sample)' : `${st.cpu.percent}% (sampled ${st.ts})`],
      ['memory', `${bytesLabel(m.usedBytes)} used / ${bytesLabel(m.totalBytes)} total (${bytesLabel(m.availableBytes)} available)`],
      ['swap', `${bytesLabel(m.swapTotalBytes - m.swapFreeBytes)} used / ${bytesLabel(m.swapTotalBytes)} total`],
      ['workspace', `${bytesLabel(used)} used / ${bytesLabel(quota)} quota (${pct}%) — basis: ${st.storage.quotaBasis}`],
      ['runtime filesystem', fsInfo ? `${fsInfo.path}: ${bytesLabel(fsInfo.totalBytes)} total, ${bytesLabel(fsInfo.availableBytes)} available` : 'Not available in this runtime'],
      ['host:/', 'Not available in this runtime (no host directory is exposed)'],
    ];
    const w = Math.max(...rows.map(([k]) => k.length));
    return `Muse OS system status (captured ${st.ts})\n\n` + rows.map(([k, v]) => `  ${k.padEnd(w + 2)}${v}`).join('\n');
  },
  'fastfetch': async (ctx) => {
    if (ctx.rest.length) fail('fastfetch: no options are supported');
    const st = await readStatus();
    const cfg = getConfig();
    const m = st.mem;
    const used = st.storage.usedBytes;
    const quota = st.storage.quotaBytes;
    const pct = quota ? ((used / quota) * 100).toFixed(2) : '0.00';
    const memPct = m.totalBytes ? Math.round((m.usedBytes / m.totalBytes) * 100) : null;
    const fsInfo = st.storage.runtimeFs;
    const load = st.cpu.load || [0, 0, 0];
    const cpuPct = st.cpu.percent === null || st.cpu.percent === undefined ? 'utilisation sampling…' : `${st.cpu.percent}% sampled`;
    const rows = [
      ['OS', `${cfg.osName} v${cfg.version} (build guide/spec ${GUIDE_VERSION})`],
      ['Host', terminalHostName()],
      ['User / Session', `${cfg.terminalUsername} · session ${ctx.session.id} · ${ctx.session.cwd}`],
      ['Uptime', `${fmtDuration(st.uptimeSec)} (/proc/uptime)`],
      ['CPU', `${st.cpu.cores} cores · load ${load.map((x) => x.toFixed(2)).join(' / ')} · ${cpuPct}`],
      ['Memory', `${bytesLabel(m.usedBytes)} / ${bytesLabel(m.totalBytes)}${memPct === null ? '' : ` (${memPct}%)`} · swap ${bytesLabel(m.swapTotalBytes - m.swapFreeBytes)} / ${bytesLabel(m.swapTotalBytes)}`],
      ['Workspace', `${bytesLabel(used)} / ${bytesLabel(quota)} (${pct}%) · basis ${st.storage.quotaBasis}`],
      ['Runtime FS', fsInfo ? `${bytesLabel(fsInfo.totalBytes)} total · ${bytesLabel(fsInfo.availableBytes)} available (runtime disk, not the whole host)` : 'not measured in this runtime'],
      ['Runtime', `Node ${process.version} · ${process.platform}/${process.arch} · kernel ${os.release()} (os.release)`],
    ];
    return renderFastfetch(rows, ctx.cols || 80);
  },
  'df': async (ctx) => {
    const { flags } = splitFlags(ctx.args, { boolFlags: 'h'  }, ctx.cmd);
    const st = await readStatus();
    const used = st.storage.usedBytes;
    const quota = st.storage.quotaBytes;
    const pct = quota ? `${Math.round((used / quota) * 100)}%` : '-';
    const fmt = flags.h ? bytesLabel : (n) => String(n);
    const fsInfo = st.storage.runtimeFs;
    const rows = [
      ['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'],
      ['workspace (quota)', fmt(quota), fmt(used), fmt(Math.max(0, quota - used)), pct, 'v:/'],
    ];
    if (fsInfo) {
      const usedFs = fsInfo.totalBytes - fsInfo.availableBytes;
      rows.push([fsInfo.path, fmt(fsInfo.totalBytes), fmt(usedFs), fmt(fsInfo.availableBytes), `${Math.round((usedFs / fsInfo.totalBytes) * 100)}%`, 'runtime']);
    } else {
      rows.push(['runtime filesystem', 'Not available', 'in this runtime', '', '', '']);
    }
    const ws = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    return rows.map((r) => r.map((c, i) => c.padEnd(ws[i])).join('  ').trimEnd()).join('\n');
  },
  'free': async (ctx) => {
    const { flags } = splitFlags(ctx.args, { boolFlags: 'h'  }, ctx.cmd);
    const st = await readStatus();
    const m = st.mem;
    const f = flags.h ? bytesLabel : (n) => String(n);
    const used = m.totalBytes - m.availableBytes;
    const rows = [
      ['', 'total', 'used', 'free', 'shared', 'buff/cache', 'available'],
      ['Mem:', f(m.totalBytes), f(used), f(m.availableBytes), '0B', f(m.buffersBytes + m.cachedBytes), f(m.availableBytes)],
      ['Swap:', f(m.swapTotalBytes), f(m.swapTotalBytes - m.swapFreeBytes), f(m.swapFreeBytes), '', '', ''],
    ];
    const ws = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
    return rows.map((r) => r.map((c, i) => (i === 0 ? c.padEnd(ws[0]) : c.padStart(ws[i]))).join('  ')).join('\n');
  },
  'quota': async () => {
    const st = await readStatus();
    const cfg = getConfig();
    const used = st.storage.usedBytes;
    const quota = st.storage.quotaBytes;
    const pct = quota ? ((used / quota) * 100).toFixed(2) : '0.00';
    return `Workspace quota: ${bytesLabel(quota)}\nUsed:             ${bytesLabel(used)} (${pct}%)\nAvailable:        ${bytesLabel(Math.max(0, quota - used))}\nBasis:            ${st.storage.quotaBasis}${cfg.measuredFilesystemBytes ? ` — half of ${bytesLabel(cfg.measuredFilesystemBytes)} measured at ${cfg.measuredFilesystemPath}` : ''}\nTrash is enabled: trashed items still count toward this quota — restore or empty them in Files > Trash.`;
  },
  'clear': () => ({ clear: true, output: '' }),
  'history': (ctx) => {
    const h = ctx.session.history;
    return h.map((l, i) => `${String(i + 1).padStart(4, ' ')}  ${l}`).join('\n');
  },
  'echo': (ctx) => ctx.rest.join(' '),
  'pwd': (ctx) => ctx.session.cwd,
  'cd': async (ctx) => {
    if (ctx.rest.length > 1) fail('cd: too many arguments');
    const target = ctx.rest[0] || 'v:/';
    let vp;
    try { vp = resolveVPath(ctx.session.cwd, target, 'cd'); }
    catch (e) {
      if (/escapes the workspace root/.test(e.message)) { ctx.session.cwd = 'v:/'; return { output: '' }; }
      throw e;
    }
    const st = await lstatAbs(absOf(vp));
    if (!st) fail(`cd: ${target}: No such file or directory`);
    if (!st.isDirectory()) fail(`cd: ${target}: Not a directory`);
    ctx.session.cwd = vp;
    return { output: '', cwdChanged: true };
  },
  'ls': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'laFh1'  }, ctx.cmd);
    const all = !!flags.a; const long = !!flags.l; const classify = !!flags.F;
    const targets = rest.length ? rest : ['.'];
    const out = [];
    for (const t of targets) {
      const vp = resolveVPath(ctx.session.cwd, t, 'ls');
      const st = await lstatAbs(absOf(vp));
      if (!st) { out.push(`ls: cannot access '${t}': No such file or directory`); continue; }
      if (targets.length > 1) out.push(`${t}:`);
      if (!st.isDirectory()) {
        out.push(renderLsName(baseName(vp), false, classify));
        continue;
      }
      const names = (await fs.readdir(absOf(vp))).filter((n) => all || !n.startsWith('.')).sort((a, b) => a.localeCompare(b));
      if (!names.length) continue;
      if (long) {
        out.push(`total ${names.reduce((a, n) => a + 4, 0) / 1}`);
        for (const n of names) {
          const cst = await lstatAbs(path.join(absOf(vp), n));
          const isDir = cst.isDirectory();
          const mode = isDir ? 'drwxr-xr-x' : '-rw-r--r--';
          const size = isDir ? 4096 : cst.size;
          const sz = flags.h ? bSize(size) : String(size);
          out.push(`${mode} 1 ${getConfig().terminalUsername} ${getConfig().terminalUsername} ${sz.padStart(6, ' ')} ${lsDate(cst.mtime)} ${isDir ? (BLUE + n + RESET) : n}${classify && isDir ? '/' : ''}`);
        }
      } else {
        out.push(names.map((n) => renderLsName(n, '?', null)).join('  ')); // replaced below
        out.pop();
        const cells = [];
        for (const n of names) {
          const cst = await lstatAbs(path.join(absOf(vp), n));
          const isDir = cst && cst.isDirectory();
          cells.push((isDir ? BLUE + n + RESET : n) + (classify && isDir ? '/' : ''));
        }
        // simple column layout (4 columns when wide enough)
        const plain = names.map((n, i) => ({ n, isDir: cells[i].startsWith(BLUE) }));
        const colW = Math.max(8, ...plain.map((x) => x.n.length + 2));
        const cols = Math.max(1, Math.min(4, Math.floor(80 / colW)));
        for (let i = 0; i < cells.length; i += cols) out.push(cells.slice(i, i + cols).join('  '));
      }
    }
    return out.join('\n');
  },
  'cat': async (ctx) => {
    if (!ctx.rest.length) fail('cat: missing file operand');
    const out = [];
    for (const f of ctx.rest) {
      const vp = resolveVPath(ctx.session.cwd, f, 'cat');
      const st = await lstatAbs(absOf(vp));
      if (!st) { out.push(`cat: ${f}: No such file or directory`); continue; }
      if (st.isDirectory()) { out.push(`cat: ${f}: Is a directory`); continue; }
      if (st.size > 5 * 1024 * 1024) { out.push(`cat: ${f}: file is too large for the terminal (limit 5 MiB) — use Preview or the Editor`); continue; }
      const txt = await fs.readFile(absOf(vp), 'utf8');
      const lines = txt.split('\n');
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      if (lines.length > CAT_LINES) {
        out.push(...lines.slice(0, CAT_LINES));
        out.push(`[cat: output truncated at ${CAT_LINES} lines — ${lines.length} lines total]`);
      } else out.push(...lines);
    }
    return out.join('\n');
  },
  'head': async (ctx) => readHeadTail(ctx, false),
  'tail': async (ctx) => readHeadTail(ctx, true),
  'grep': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'ni'  }, ctx.cmd);
    if (rest.length < 2) fail(/[ctx]/.test('') ? '' : 'grep: usage: grep [-n -i] pattern file...');
    const [pattern, ...files] = rest;
    let re;
    try { re = new RegExp(pattern, flags.i ? 'i' : ''); } catch (e) { fail(`grep: invalid pattern: ${e.message}`); }
    const out = [];
    let count = 0;
    for (const f of files) {
      const vp = resolveVPath(ctx.session.cwd, f, 'grep');
      const st = await lstatAbs(absOf(vp));
      if (!st) { out.push(`grep: ${f}: No such file or directory`); continue; }
      if (st.isDirectory()) { out.push(`grep: ${f}: Is a directory (grep here does not search folders recursively)`); continue; }
      const txt = await fs.readFile(absOf(vp), 'utf8');
      const lines = txt.split('\n');
      lines.forEach((line, i) => {
        if (!re.test(line)) return;
        count += 1;
        if (out.join('\n').length > OUT_CAP) return;
        const prefix = (files.length > 1 ? `${f}:` : '') + (flags.n ? `${i + 1}:` : '');
        out.push(prefix + line);
      });
    }
    return out.join('\n');
  },
  'wc': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'lwc'  }, ctx.cmd);
    if (!rest.length) fail('wc: missing file operand');
    const want = { l: !!flags.l, w: !!flags.w, c: !!flags.c };
    const anyFlag = want.l || want.w || want.c;
    const rows = [];
    for (const f of rest) {
      const vp = resolveVPath(ctx.session.cwd, f, 'wc');
      const st = await lstatAbs(absOf(vp));
      if (!st) { rows.push(`wc: ${f}: No such file or directory`); continue; }
      if (st.isDirectory()) { rows.push(`wc: ${f}: Is a directory`); continue; }
      const txt = await fs.readFile(absOf(vp), 'utf8');
      const lines = txt === '' ? 0 : txt.split('\n').length - (txt.endsWith('\n') ? 1 : 0);
      const words = txt.split(/\s+/).filter(Boolean).length;
      const bytes = Buffer.byteLength(txt, 'utf8');
      const cols = [];
      if (!anyFlag || want.l) cols.push(String(lines).padStart(6, ' '));
      if (!anyFlag || want.w) cols.push(String(words).padStart(6, ' '));
      if (!anyFlag || want.c) cols.push(String(bytes).padStart(6, ' '));
      rows.push(`${cols.join(' ')} ${f}`);
    }
    return rows.join('\n');
  },
  'tree': async (ctx) => {
    const { rest } = splitFlags(ctx.args, { valueFlags: 'L' }, ctx.cmd);
    const target = rest[0] || '.';
    const vp = resolveVPath(ctx.session.cwd, target, 'tree');
    const root = await lstatAbs(absOf(vp));
    if (!root) fail(`tree: ${target}: No such file or directory`);
    if (!root.isDirectory()) return `${target}`;
    const lines = [target === '.' ? '.' : target];
    let dirs = 0; let files = 0; let truncated = false;
    async function walk(abs, prefix, depth) {
      if (truncated) return;
      let names;
      try { names = (await fs.readdir(abs)).filter((n) => !n.startsWith('.')).sort((a, b) => a.localeCompare(b)); } catch { return; }
      for (let i = 0; i < names.length; i++) {
        if (dirs + files >= WALK_CAP) { truncated = true; return; }
        const n = names[i];
        const cabs = path.join(abs, n);
        const cst = await lstatAbs(cabs);
        const last = i === names.length - 1;
        const isDir = cst && cst.isDirectory();
        lines.push(`${prefix}${last ? '└── ' : '├── '}${n}${isDir ? '' : ''}`);
        if (isDir) {
          dirs += 1;
          if (depth + 1 <= TREE_DEPTH) await walk(cabs, prefix + (last ? '    ' : '│   '), depth + 1);
        } else files += 1;
      }
    }
    await walk(absOf(vp), '', 1);
    lines.push('');
    lines.push(`${dirs} directories, ${files} files${truncated ? ` (listing capped at ${WALK_CAP} entries)` : ''}`);
    return lines.join('\n');
  },
  'find': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { valueFlags: 'name' }, ctx.cmd);
    const start = rest[0] || '.';
    const vp = resolveVPath(ctx.session.cwd, start, 'find');
    const st = await lstatAbs(absOf(vp));
    if (!st) fail(`find: '${start}': No such file or directory`);
    let nameRe = null;
    if (flags.name) {
      const esc = flags.name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
      nameRe = new RegExp(`^${esc}$`);
    }
    const out = [];
    let capped = false;
    async function walkRel(abs, rel) {
      let names;
      try { names = (await fs.readdir(abs)).sort(); } catch { return; }
      for (const n of names) {
        if (capped) return;
        const cabs = path.join(abs, n);
        const cst = await lstatAbs(cabs);
        const crel = rel === '.' ? `./${n}` : `${rel}/${n}`;
        if (!nameRe || nameRe.test(n)) {
          out.push(crel);
          if (out.length >= WALK_CAP) { capped = true; return; }
        }
        if (cst && cst.isDirectory()) await walkRel(cabs, crel);
        if (capped) return;
      }
    }
    if (!st.isDirectory()) return start;
    if (!nameRe) { out.push('.'); if (out.length >= WALK_CAP) capped = true; }
    await walkRel(absOf(vp), '.');
    if (capped) out.push(`[find: listing capped at ${WALK_CAP} entries]`);
    return out.join('\n');
  },
  'mkdir': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'p'  }, ctx.cmd);
    if (!rest.length) fail('mkdir: missing operand');
    const out = [];
    for (const d of rest) {
      const vp = resolveVPath(ctx.session.cwd, d, 'mkdir');
      const segs = store.parseVPath(vp);
      if (!segs.length) { out.push(`mkdir: cannot create directory '${d}': File exists`); continue; }
      if (flags.p) {
        let cur = 'v:/';
        for (const s of segs) {
          const next = cur === 'v:/' ? `v:/${s}` : `${cur}/${s}`;
          const st = await lstatAbs(absOf(next));
          if (!st) await fs.mkdir(absOf(next)).catch((e) => out.push(`mkdir: cannot create directory '${d}': ${e.code === 'EEXIST' ? 'File exists' : e.message}`));
          else if (!st.isDirectory()) { out.push(`mkdir: cannot create directory '${d}': File exists`); break; }
          cur = next;
        }
      } else {
        const st = await lstatAbs(absOf(vp));
        if (st) { out.push(`mkdir: cannot create directory '${d}': File exists`); continue; }
        const parent = await lstatAbs(absOf(store.vpathOf(segs.slice(0, -1))));
        if (!parent) { out.push(`mkdir: cannot create directory '${d}': No such file or directory`); continue; }
        await fs.mkdir(absOf(vp)).catch((e) => out.push(`mkdir: cannot create directory '${d}': ${e.message}`));
      }
    }
    return { output: out.join('\n'), audit: rest };
  },
  'touch': async (ctx) => {
    if (!ctx.rest.length) fail('touch: missing file operand');
    const out = [];
    for (const f of ctx.rest) {
      const vp = resolveVPath(ctx.session.cwd, f, 'touch');
      const segs = store.parseVPath(vp);
      if (!segs.length) { out.push(`touch: cannot touch '${f}': Is a directory`); continue; }
      const st = await lstatAbs(absOf(vp));
      try {
        if (st) await fs.utimes(absOf(vp), new Date(), new Date());
        else {
          const parent = await lstatAbs(absOf(store.vpathOf(segs.slice(0, -1))));
          if (!parent) { out.push(`touch: cannot touch '${f}': No such file or directory`); continue; }
          const fh = await fs.open(absOf(vp), 'wx', 0o644); await fh.close();
          store.bumpVersion(vp);
        }
      } catch (e) {
        out.push(`touch: cannot touch '${f}': ${e.code === 'EACCES' ? 'Permission denied' : e.message}`);
      }
    }
    return { output: out.join('\n'), audit: ctx.rest };
  },
  'cp': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'rR'  }, ctx.cmd);
    const recursive = !!(flags.r || flags.R);
    if (rest.length < 2) fail('cp: missing destination file operand\nusage: cp [-r] source... dest');
    const destArg = rest[rest.length - 1];
    const srcs = rest.slice(0, -1);
    const destVp = resolveVPath(ctx.session.cwd, destArg, 'cp');
    const destSt = await lstatAbs(absOf(destVp));
    const out = [];
    let auditTargets = [];
    for (const s of srcs) {
      const srcVp = resolveVPath(ctx.session.cwd, s, 'cp');
      const st = await lstatAbs(absOf(srcVp));
      if (!st) { out.push(`cp: cannot stat '${s}': No such file or directory`); continue; }
      if (st.isDirectory() && !recursive) { out.push(`cp: -r not specified; omitting directory '${s}'`); continue; }
      if (st.isDirectory()) {
        // compute destination folder
        const destIsDir = destSt && destSt.isDirectory();
        const finalVp = destIsDir ? `${destVp === 'v:/' ? 'v:/' : destVp + '/'}${baseName(srcVp)}` : destVp;
        if (await lstatAbs(absOf(finalVp))) { out.push(`cp: will not overwrite '${dispPath(ctx.session.cwd, finalVp)}' (it already exists — use the Files app to choose Replace)`); continue; }
        await copyDirRecursive(absOf(srcVp), absOf(finalVp));
        auditTargets.push(finalVp);
        continue;
      }
      const destIsDir = destSt && destSt.isDirectory();
      let finalVp;
      if (destIsDir) finalVp = destVp === 'v:/' ? `v:/${baseName(srcVp)}` : `${destVp}/${baseName(srcVp)}`;
      else if (rest.length === 2 && !destIsDir) finalVp = destVp;
      else { out.push(`cp: target '${destArg}' is not a directory`); continue; }
      if (await lstatAbs(absOf(finalVp))) { out.push(`cp: will not overwrite '${dispPath(ctx.session.cwd, finalVp)}' (it already exists — use the Files app to choose Replace)`); continue; }
      await fs.copyFile(absOf(srcVp), absOf(finalVp));
      store.bumpVersion(finalVp);
      auditTargets.push(finalVp);
    }
    return { output: out.join('\n'), audit: auditTargets };
  },
  'mv': async (ctx) => {
    if (ctx.rest.length < 2) fail('mv: missing destination file operand\nusage: mv source... dest');
    const destArg = ctx.rest[ctx.rest.length - 1];
    const srcs = ctx.rest.slice(0, -1);
    const destVp = resolveVPath(ctx.session.cwd, destArg, 'mv');
    const destSt = await lstatAbs(absOf(destVp));
    const out = [];
    const auditTargets = [];
    for (const s of srcs) {
      const srcVp = resolveVPath(ctx.session.cwd, s, 'mv');
      const st = await lstatAbs(absOf(srcVp));
      if (!st) { out.push(`mv: cannot stat '${s}': No such file or directory`); continue; }
      if (srcVp === 'v:/') { out.push('mv: cannot move the workspace root'); continue; }
      const destIsDir = destSt && destSt.isDirectory();
      const finalVp = destIsDir ? (destVp === 'v:/' ? `v:/${baseName(srcVp)}` : `${destVp}/${baseName(srcVp)}`) : destVp;
      if (finalVp === srcVp) { out.push(`mv: '${s}' and '${dispPath(ctx.session.cwd, finalVp)}' are the same file`); continue; }
      if (destIsDir && destVp.startsWith(srcVp + '/')) { out.push(`mv: cannot move '${s}' to a subdirectory of itself, '${destArg}'`); continue; }
      if (await lstatAbs(absOf(finalVp))) { out.push(`mv: will not overwrite '${dispPath(ctx.session.cwd, finalVp)}' (it already exists — use the Files app to choose Replace)`); continue; }
      try { await fs.rename(absOf(srcVp), absOf(finalVp)); auditTargets.push(finalVp); }
      catch (e) { out.push(`mv: cannot move '${s}' to '${destArg}': ${e.code === 'EXDEV' ? 'Invalid cross-device link' : e.message}`); }
    }
    return { output: out.join('\n'), audit: auditTargets };
  },
  'rm': async (ctx) => {
    const { flags, rest } = splitFlags(ctx.args, { boolFlags: 'rf'  }, ctx.cmd);
    if (!rest.length) fail('rm: missing operand');
    const out = [];
    const auditTargets = [];
    for (const t of rest) {
      const vp = resolveVPath(ctx.session.cwd, t, 'rm');
      if (vp === 'v:/') { out.push("rm: it is dangerous to operate recursively on 'v:/' — refused"); continue; }
      const st = await lstatAbs(absOf(vp));
      if (!st) { out.push(`rm: cannot remove '${t}': No such file or directory`); continue; }
      if (st.isDirectory() && !(flags.r || flags.R)) { out.push(`rm: cannot remove '${t}': Is a directory`); continue; }
      try {
        await store.trashEntry(vp);
        auditTargets.push(vp);
      } catch (e) { out.push(`rm: cannot remove '${t}': ${e.message}`); }
    }
    return { output: out.join('\n'), audit: auditTargets };
  },
  'rmdir': async (ctx) => {
    if (!ctx.rest.length) fail('rmdir: missing operand');
    const out = [];
    const auditTargets = [];
    for (const t of ctx.rest) {
      const vp = resolveVPath(ctx.session.cwd, t, 'rmdir');
      const st = await lstatAbs(absOf(vp));
      if (!st) { out.push(`rmdir: failed to remove '${t}': No such file or directory`); continue; }
      if (!st.isDirectory()) { out.push(`rmdir: failed to remove '${t}': Not a directory`); continue; }
      const kids = await fs.readdir(absOf(vp));
      if (kids.length) { out.push(`rmdir: failed to remove '${t}': Directory not empty`); continue; }
      try { await store.trashEntry(vp); auditTargets.push(vp); }
      catch (e) { out.push(`rmdir: failed to remove '${t}': ${e.message}`); }
    }
    return { output: out.join('\n'), audit: auditTargets };
  },
  'open': async (ctx) => {
    if (ctx.rest.length !== 1) fail('open: usage: open <file>');
    const vp = resolveVPath(ctx.session.cwd, ctx.rest[0], 'open');
    const st = await lstatAbs(absOf(vp));
    if (!st) fail(`open: ${ctx.rest[0]}: No such file or directory`);
    if (st.isDirectory()) fail(`open: ${ctx.rest[0]}: Is a directory (use cd)`);
    return { output: '', action: { type: 'open', path: vp } };
  },
  'edit': async (ctx) => openForEdit(ctx),
  'vim': async (ctx) => openForEdit(ctx),
};

async function openForEdit(ctx) {
  if (ctx.rest.length !== 1) fail('edit: usage: edit <file>');
  const arg = ctx.rest[0];
  const vp = resolveVPath(ctx.session.cwd, arg, 'edit');
  const st = await lstatAbs(absOf(vp));
  if (st && st.isDirectory()) fail(`edit: ${arg}: Is a directory`);
  if (!st) {
    const segs = store.parseVPath(vp);
    const parent = await lstatAbs(absOf(store.vpathOf(segs.slice(0, -1))));
    if (!parent) fail(`edit: ${arg}: No such file or directory`);
    await fs.writeFile(absOf(vp), '', { flag: 'wx' });
    store.bumpVersion(vp);
  }
  return { output: '', action: { type: 'edit', path: vp } };
}

async function copyDirRecursive(srcAbs, dstAbs) {
  await fs.mkdir(dstAbs, { recursive: true });
  for (const n of await fs.readdir(srcAbs)) {
    const s = path.join(srcAbs, n); const d = path.join(dstAbs, n);
    const st = await lstatAbs(s);
    if (st && st.isDirectory()) await copyDirRecursive(s, d);
    else if (st && st.isFile()) await fs.copyFile(s, d);
  }
}

async function readHeadTail(ctx, tail) {
  const cmd = tail ? 'tail' : 'head';
  const { flags, rest } = splitFlags(ctx.args, { valueFlags: 'n' }, ctx.cmd);
  let n = 10;
  if (flags.n !== undefined) {
    const v = Number(flags.n);
    if (!Number.isFinite(v) || v < 1) fail(`${cmd}: invalid number of lines: '${flags.n}'`);
    n = Math.floor(v);
  }
  const files = rest;
  if (!files.length) fail(`${cmd}: missing file operand`);
  const out = [];
  for (const f of files) {
    const vp = resolveVPath(ctx.session.cwd, f, cmd);
    const st = await lstatAbs(absOf(vp));
    if (!st) { out.push(`${cmd}: cannot open '${f}' for reading: No such file or directory`); continue; }
    if (st.isDirectory()) { out.push(`${cmd}: error reading '${f}': Is a directory`); continue; }
    const txt = await fs.readFile(absOf(vp), 'utf8');
    const lines = txt.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const slice = tail ? lines.slice(-n) : lines.slice(0, n);
    if (files.length > 1) out.push(`==> ${f} <==`);
    out.push(...slice);
  }
  return out.join('\n');
}

function renderLsName(name, isDir, classify) { return (isDir ? BLUE + name + RESET : name) + (classify && isDir ? '/' : ''); }

// ---------------- execution ----------------

export async function runTerminal(sessionId, line, opts = {}) {
  await loadTerminal();
  const session = getSession(sessionId);
  const raw = String(line ?? '').replace(/[\r\n]+/g, ' ');
  const trimmed = raw.trim();
  if (!trimmed) return { id: session.id, cwd: session.cwd, prompt: promptFor(session), output: '' };
  if (trimmed.length > 2000) fail('command line too long (limit 2000 characters)');

  // history first (capped)
  session.history.push(trimmed);
  if (session.history.length > HISTORY_CAP) session.history.splice(0, session.history.length - HISTORY_CAP);

  let result;
  try {
    const tokens = tokenize(trimmed);
    if (!tokens.length) return { id: session.id, cwd: session.cwd, prompt: promptFor(session), output: '' };
    const cmd = tokens[0];
    const args = tokens.slice(1);
    const handler = Object.prototype.hasOwnProperty.call(handlers, cmd) ? handlers[cmd] : null;
    if (!handler) {
      fail(`${cmd}: command not found. This terminal is English-only and allowlisted — type 'help' to see the commands it supports (python, node, bash, sh, sudo and package managers are not available).`);
    }
    const ctx = { cmd, args, rest: args, session, cwd: session.cwd, config: getConfig(), cols: opts.cols };
    result = await handler(ctx);
    if (typeof result === 'string') result = { output: result };
    if (result && result.audit) {
      const { audit } = await import('./audit.mjs');
      await audit({ action: `term.${cmd}`, target: result.audit.join(','), result: 'ok' });
    }
  } catch (e) {
    const msg = e instanceof TermError ? e.message : (e instanceof HttpError ? e.message : 'the command failed');
    const { audit } = await import('./audit.mjs');
    await audit({ action: 'term.rejected', target: tokensName(trimmed), result: 'rejected', note: msg.slice(0, 200) });
    result = { output: msg, err: true };
  }
  await persist();
  let output = result.output || '';
  if (result.action) {
    // return the action to the client; history still saved
    const { audit: _a, ...rest } = result;
    return { id: session.id, cwd: session.cwd, prompt: promptFor(session), output, action: rest.action };
  }
  if (output.length > OUT_CAP) {
    output = output.slice(0, OUT_CAP) + '\n[output truncated at 64 KB]';
    result.output = output;
  }
  return { id: session.id, cwd: session.cwd, prompt: promptFor(session), output, err: !!result.err, clear: !!result.clear };
}

function tokensName(line) {
  const m = /^(\S+)/.exec(line);
  return m ? m[1] : '';
}

// ---------------- completion ----------------

export async function completeTerminal(sessionId, line) {
  await loadTerminal();
  const session = getSession(sessionId);
  const text = String(line ?? '');
  const endsWithSpace = /\s$/.test(text);
  const parts = text.trimStart().split(/\s+/).filter(Boolean);
  if (!text.trim() || (parts.length === 1 && !endsWithSpace)) {
    const prefix = parts[0] || '';
    const cmds = [...HELP_MAP.keys()].filter((c) => c.startsWith(prefix)).sort();
    return { kind: 'command', prefix, candidates: cmds };
  }
  // path completion for the last token
  const tokenRaw = endsWithSpace ? '' : (parts[parts.length - 1] || '');
  const slash = tokenRaw.lastIndexOf('/');
  const dirPart = slash >= 0 ? tokenRaw.slice(0, slash + 1) : '';
  const basePart = slash >= 0 ? tokenRaw.slice(slash + 1) : tokenRaw;
  let dirVp;
  try { dirVp = resolveVPath(session.cwd, dirPart || '.', 'complete'); } catch { return { kind: 'path', dirPart, basePart, candidates: [] }; }
  const st = await lstatAbs(absOf(dirVp));
  if (!st || !st.isDirectory()) return { kind: 'path', dirPart, basePart, candidates: [] };
  const names = (await fs.readdir(absOf(dirVp))).filter((n) => n.startsWith(basePart)).sort();
  const candidates = [];
  for (const n of names) {
    const cst = await lstatAbs(path.join(absOf(dirVp), n));
    candidates.push(n + (cst && cst.isDirectory() ? '/' : ''));
  }
  return { kind: 'path', dirPart, basePart, candidates };
}
