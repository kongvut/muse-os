// Live system status read from /proc and statfs (honest values only; nothing faked).
import { promises as fs, statfsSync } from 'node:fs';
import os from 'node:os';
import { DATA_DIR, getConfig } from './config.mjs';
import { usedBytes } from './store.mjs';

let lastCpu = null; // { total, idle, cores: [{total, idle}] }

function readCpuSample() {
  const txt = globalThis.__museProcStat || '';
  return txt;
}

export async function readProc() {
  const [stat, meminfo, uptime, loadavg] = await Promise.all([
    fs.readFile('/proc/stat', 'utf8').catch(() => ''),
    fs.readFile('/proc/meminfo', 'utf8').catch(() => ''),
    fs.readFile('/proc/uptime', 'utf8').catch(() => '0 0'),
    fs.readFile('/proc/loadavg', 'utf8').catch(() => '0 0 0 0 0'),
  ]);
  return { stat, meminfo, uptime, loadavg };
}

function parseCpuLines(stat) {
  const lines = stat.split('\n').filter((l) => l.startsWith('cpu'));
  const out = [];
  for (const l of lines) {
    const parts = l.trim().split(/\s+/);
    const name = parts.shift();
    const nums = parts.map(Number);
    const idle = (nums[3] || 0) + (nums[4] || 0);
    const total = nums.reduce((a, b) => a + b, 0);
    out.push({ name, total, idle });
  }
  return out;
}

export async function status() {
  const cfg = getConfig();
  const { stat, meminfo, uptime, loadavg } = await readProc();
  const cpus = parseCpuLines(stat);
  const agg = cpus.find((c) => c.name === 'cpu') || { total: 0, idle: 0 };
  const perCore = cpus.filter((c) => c.name !== 'cpu');

  let percent = null; let perCorePercent = null;
  if (lastCpu && agg.total > lastCpu.total) {
    const dt = agg.total - lastCpu.total;
    const di = agg.idle - lastCpu.idle;
    percent = Math.max(0, Math.min(100, Math.round(((dt - di) / dt) * 1000) / 10));
    if (lastCpu.perCore && perCore.length === lastCpu.perCore.length) {
      perCorePercent = perCore.map((c, i) => {
        const p = lastCpu.perCore[i];
        const t = c.total - p.total; const id = c.idle - p.idle;
        if (t <= 0) return 0;
        return Math.max(0, Math.min(100, Math.round(((t - id) / t) * 1000) / 10));
      });
    }
  }
  lastCpu = { total: agg.total, idle: agg.idle, perCore };

  const mem = parseMeminfo(meminfo);
  const [up, _idle] = uptime.trim().split(/\s+/).map(Number);
  const [l1, l5, l15] = loadavg.trim().split(/\s+/).slice(0, 3).map(Number);

  const quotaBytes = cfg.workspaceQuotaBytes;
  let usedBytesVal = 0;
  try { usedBytesVal = await usedBytes(); } catch { /* ignore */ }

  let fsInfo = null;
  try {
    const s = statfsSync(DATA_DIR);
    fsInfo = { path: DATA_DIR, totalBytes: Number(s.bsize) * Number(s.blocks), availableBytes: Number(s.bsize) * Number(s.bavail) };
  } catch { fsInfo = null; }

  return {
    ts: new Date().toISOString(),
    uptimeSec: Math.round(up || 0),
    cpu: {
      cores: os.cpus().length,
      load: [l1, l5, l15],
      percent,
      perCorePercent,
    },
    mem: mem,
    storage: {
      quotaBytes,
      usedBytes: usedBytesVal,
      quotaBasis: cfg.workspaceQuotaBasis,
      runtimeFs: fsInfo,
    },
  };
}

function parseMeminfo(txt) {
  const map = {};
  for (const line of txt.split('\n')) {
    const m = /^(\w+):\s+(\d+)\s*kB/.exec(line);
    if (m) map[m[1]] = Number(m[2]) * 1024;
  }
  const total = map.MemTotal || 0;
  const free = map.MemFree || 0;
  const buffers = map.Buffers || 0;
  const cached = (map.Cached || 0) + (map.SReclaimable || 0);
  const available = map.MemAvailable !== undefined ? map.MemAvailable : free + buffers + cached;
  const used = Math.max(0, total - free - buffers - cached);
  return {
    totalBytes: total, usedBytes: used, availableBytes: available,
    buffersBytes: buffers, cachedBytes: cached,
    swapTotalBytes: map.SwapTotal || 0, swapFreeBytes: map.SwapFree || 0,
  };
}
