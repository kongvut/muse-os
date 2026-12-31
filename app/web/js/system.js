// System app: live CPU/memory/storage/uptime cards with client-side history charts
// (60-sample ring buffers), meter bars, honest source + capture-time labels, and a
// storage breakdown by type that reconciles with quota usage. Polls ~2 s only while
// the window is visible, focused and the tab is foreground; pauses otherwise.
import { api } from './api.js';
import { openWindow } from './wm.js';
import { fmtBytes } from './ui.js';

const SAMPLES = 60;
let sys = null;

export function openSystemWindow() {
  const existing = document.querySelector('.win[data-app=system]');
  if (existing) {
    const w = sys && sys.win;
    if (w) { w.restore(); w.focus(); }
    return w || null;
  }
  const root = document.createElement('div');
  root.className = 'sys';
  root.innerHTML = `
    <div class="sys-head">
      <div class="sys-head-title"><strong>System</strong><span class="sys-src" data-el="src"></span></div>
      <div class="sys-head-actions">
        <span class="chip" data-el="updated">—</span>
        <button type="button" class="btn" data-el="refresh">รีเฟรช</button>
      </div>
    </div>
    <div class="sys-grid" data-el="grid"></div>
    <div class="sys-breakdown" data-el="breakdown"></div>`;
  const win = openWindow({ appId: 'system', title: 'System', width: 860, height: 620, minWidth: 320, minHeight: 260, singleton: true, content: root });
  sys = { win, root, timer: null, samples: { cpu: [], mem: [] }, tickCount: 0, storage: null, status: null, closed: false };

  root.querySelector('[data-el=refresh]').addEventListener('click', () => tick(true));
  win.onClose = () => { sys.closed = true; clearInterval(sys.timer); sys = null; };

  buildCards(root);
  tick(true);
  sys.timer = setInterval(() => tick(false), 2000);
  return win;
}

function canPoll() {
  if (!sys || sys.closed) return false;
  if (document.visibilityState !== 'visible') return false;
  if (sys.win.minimized) return false;
  return sys.win.el.classList.contains('focused');
}

function meter(pct, label) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const cls = p >= 90 ? 'crit' : p >= 70 ? 'warn' : 'ok';
  return `<div class="mtr" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}" aria-label="${label}"><span class="mtr-fill ${cls}" style="width:${p}%"></span></div>`;
}

function sparkline(samples, { fixedMax = null } = {}) {
  const n = SAMPLES;
  const arr = samples.slice(-n);
  if (!arr.length) return `<svg class="spark" viewBox="0 0 120 32" preserveAspectRatio="none" aria-hidden="true"></svg>`;
  const max = fixedMax !== null ? fixedMax : Math.max(1, ...arr) * 1.15;
  const pts = arr.map((v, i) => {
    const x = arr.length === 1 ? 120 : (i / (n - 1)) * 120;
    const y = 30 - Math.max(0, Math.min(1, v / max)) * 28;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg class="spark" viewBox="0 0 120 32" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

function buildCards(root) {
  const grid = root.querySelector('[data-el=grid]');
  grid.innerHTML = `
    <section class="sys-card" data-card="cpu">
      <h4>CPU</h4>
      <div class="sys-big" data-el="cpu-big">—</div>
      ${meter(0, 'CPU utilisation')}
      <div class="spark-box" data-el="cpu-spark"></div>
      <div class="sys-sub" data-el="cpu-sub"></div>
      <div class="sys-cores" data-el="cpu-cores"></div>
    </section>
    <section class="sys-card" data-card="mem">
      <h4>Memory</h4>
      <div class="sys-big" data-el="mem-big">—</div>
      ${meter(0, 'Memory used')}
      <div class="spark-box" data-el="mem-spark"></div>
      <div class="sys-sub" data-el="mem-sub"></div>
    </section>
    <section class="sys-card" data-card="uptime">
      <h4>Uptime</h4>
      <div class="sys-big" data-el="uptime">—</div>
      <div class="sys-sub" data-el="uptime-sub"></div>
    </section>
    <section class="sys-card sys-card-wide" data-card="storage">
      <h4>Storage</h4>
      <div data-el="storage"></div>
    </section>`;
}

function duration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} วัน ${h} ชม. ${m} นาที`;
  if (h) return `${h} ชม. ${m} นาที`;
  return `${m} นาที`;
}

const el = (root, name) => root.querySelector(`[data-el="${name}"]`);

async function tick(force) {
  if (!sys) return;
  if (!force && !canPoll()) return;
  let st;
  try { st = await api('/api/status'); } catch { return; }
  if (!sys) return;
  sys.status = st;
  const root = sys.root;
  const cpuPct = st.cpu.percent;
  const memPct = st.mem.totalBytes ? (st.mem.usedBytes / st.mem.totalBytes) * 100 : null;
  if (typeof cpuPct === 'number') { sys.samples.cpu.push(cpuPct); if (sys.samples.cpu.length > SAMPLES) sys.samples.cpu.shift(); }
  if (memPct !== null) { sys.samples.mem.push(memPct); if (sys.samples.mem.length > SAMPLES) sys.samples.mem.shift(); }

  const cap = new Date(st.ts);
  el(root, 'updated').textContent = `อัปเดต ${cap.toLocaleTimeString('th-TH')}`;
  el(root, 'src').textContent = ` · source: /proc + statfs · ${st.cpu.cores} cores`;

  // CPU
  const cpuBig = el(root, 'cpu-big');
  if (typeof cpuPct === 'number') cpuBig.textContent = `${cpuPct}%`;
  else cpuBig.textContent = 'Not available yet';
  const cpuCard = root.querySelector('[data-card=cpu]');
  cpuCard.querySelector('.mtr').outerHTML = typeof cpuPct === 'number' ? meter(cpuPct, 'CPU utilisation') : meter(0, 'CPU utilisation');
  el(root, 'cpu-spark').innerHTML = sparkline(sys.samples.cpu, { fixedMax: 100 });
  const load = st.cpu.load || [0, 0, 0];
  el(root, 'cpu-sub').textContent = `load ${load.map((x) => x.toFixed(2)).join(' / ')} (${st.cpu.cores} cores — load scaled ÷${st.cpu.cores} = ${(load[0] / Math.max(1, st.cpu.cores)).toFixed(2)})`;
  const perCore = st.cpu.perCorePercent;
  el(root, 'cpu-cores').innerHTML = Array.isArray(perCore) && perCore.length
    ? perCore.map((p, i) => `<span class="core" title="core ${i}: ${p}%"><span class="core-fill ${p >= 90 ? 'crit' : p >= 70 ? 'warn' : 'ok'}" style="height:${Math.max(2, p)}%"></span></span>`).join('')
    : '';

  // Memory
  const mem = st.mem;
  const memBig = el(root, 'mem-big');
  memBig.textContent = memPct === null ? 'Not available' : `${fmtBytes(mem.usedBytes)} / ${fmtBytes(mem.totalBytes)} (${Math.round(memPct)}%)`;
  const memCard = root.querySelector('[data-card=mem]');
  memCard.querySelector('.mtr').outerHTML = memPct === null ? meter(0, 'Memory used') : meter(memPct, 'Memory used');
  el(root, 'mem-spark').innerHTML = sparkline(sys.samples.mem, { fixedMax: 100 });
  el(root, 'mem-sub').textContent = `buffers/cache ${fmtBytes(mem.buffersBytes + mem.cachedBytes)} · available ${fmtBytes(mem.availableBytes)} · swap ${fmtBytes(mem.swapTotalBytes - mem.swapFreeBytes)} / ${fmtBytes(mem.swapTotalBytes)}`;

  // Uptime (duration only — never a fake percentage)
  el(root, 'uptime').textContent = duration(st.uptimeSec);
  el(root, 'uptime-sub').textContent = `source: /proc/uptime · captured ${cap.toLocaleString('th-TH')}`;

  renderStorage(root, st);
  if (!sys.storage || force || sys.tickCount % 15 === 0) {
    try { sys.storage = await api('/api/storage'); } catch { /* keep previous */ }
    if (sys) renderBreakdown(root);
  }
  sys.tickCount += 1;
}

function renderStorage(root, st) {
  const host = el(root, 'storage');
  const used = st.storage.usedBytes;
  const quota = st.storage.quotaBytes;
  const pct = quota ? (used / quota) * 100 : 0;
  const fsInfo = st.storage.runtimeFs;
  const fsPct = fsInfo && fsInfo.totalBytes ? ((fsInfo.totalBytes - fsInfo.availableBytes) / fsInfo.totalBytes) * 100 : null;
  host.innerHTML = `
    <div class="st-row">
      <div class="st-lab">Workspace quota <span class="muted">(virtual workspace v:/ — ${st.storage.quotaBasis})</span></div>
      <div class="st-val">${fmtBytes(used)} / ${fmtBytes(quota)} (${pct.toFixed(2)}%)</div>
      ${meter(pct, 'Workspace quota used')}
    </div>
    <div class="st-row">
      <div class="st-lab">Runtime filesystem <span class="muted">(${fsInfo ? fsInfo.path : 'not measured'} — ${'not the whole host'})</span></div>
      <div class="st-val">${fsInfo ? `${fmtBytes(fsInfo.totalBytes - fsInfo.availableBytes)} used / ${fmtBytes(fsInfo.totalBytes)} total, ${fmtBytes(fsInfo.availableBytes)} available` : 'Not available in this runtime'}</div>
      ${fsInfo ? meter(fsPct, 'Runtime filesystem used') : ''}
    </div>
    <div class="st-row">
      <div class="st-lab">Trash <span class="muted">(counted in quota · restore or empty in Files → Trash)</span></div>
      <div class="st-val">${st.trash ? `${st.trash.files} item${st.trash.files === 1 ? '' : 's'} · ${fmtBytes(st.trash.bytes)}` : '—'}</div>
    </div>
    <div class="muted st-captured">captured ${new Date(st.ts).toLocaleString('th-TH')} · workspace, runtime disk and host disk are three different numbers</div>`;
}

const LABELS = {
  images: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', documents: 'เอกสาร', text: 'ข้อความ/โค้ด', archives: 'ไฟล์บีบอัด', other: 'อื่น ๆ', trash: 'Trash',
};
const ORDER = ['images', 'video', 'audio', 'documents', 'text', 'archives', 'other', 'trash'];
const COLORS = { images: '#006BFF', video: '#8E5BD9', audio: '#2FA36B', documents: '#E06D2A', text: '#FF9F5A', archives: '#D64545', other: '#7C705F', trash: '#B7A78F' };

function renderBreakdown(root) {
  const host = el(root, 'breakdown');
  const bd = sys.storage;
  if (!bd) { host.textContent = ''; return; }
  const cats = new Map((bd.categories || []).map((c) => [c.key, c]));
  const total = bd.usedBytes; // quota usage now includes Trash bytes
  const segs = ORDER.map((k) => ({ key: k, ...(cats.get(k) || { bytes: 0, files: 0 }) })).filter((c) => c.bytes > 0);
  const bar = segs.map((c) => `<span class="bk-seg" style="width:${total ? (c.bytes / total) * 100 : 0}%;background:${COLORS[c.key]}" title="${LABELS[c.key]}: ${fmtBytes(c.bytes)}"></span>`).join('');
  const legend = ORDER.map((k) => {
    const c = cats.get(k) || { bytes: 0, files: 0 };
    const pct = total ? (c.bytes / total) * 100 : 0;
    const pctTxt = c.bytes > 0 && pct < 0.1 ? '<0.1%' : `${pct.toFixed(1)}%`;
    return `<div class="bk-item"><span class="bk-dot" style="background:${COLORS[k]}"></span><span class="bk-name">${LABELS[k]}</span><span class="bk-count">${c.files} ไฟล์</span><span class="bk-val">${fmtBytes(c.bytes)}</span><span class="bk-pct">${pctTxt}</span></div>`;
  }).join('');
  const largest = (bd.largest || []).slice(0, 5).map((f) => `<div class="bk-file"><span class="bk-fname">${escapeHtml(f.name)}</span><span class="muted">${escapeHtml(f.path)}</span><span class="bk-fsize">${fmtBytes(f.size)}</span></div>`).join('');
  host.innerHTML = `
    <h4>Storage breakdown <span class="muted">· captured ${new Date(bd.capturedAt).toLocaleTimeString('th-TH')} · quota used ${fmtBytes(bd.usedBytes)} (includes Trash ${fmtBytes(bd.trashBytes || (cats.get('trash')?.bytes || 0))}) — segments sum to quota usage</span></h4>
    <div class="bk-bar" role="img" aria-label="Storage breakdown by type">${bar || '<span class="bk-empty">workspace ว่าง</span>'}</div>
    <div class="bk-legend">${legend}</div>
    ${largest ? `<h5>ไฟล์ใหญ่สุด</h5><div class="bk-files">${largest}</div>` : ''}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
