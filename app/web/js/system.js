// ระบบ (System) pane for Settings: CPU/memory/uptime cards, 60-sample sparklines,
// per-core bars, storage card, breakdown bar + legend + largest files.
// Polls /api/status ~2 s ONLY while the pane is active, the Settings window is focused
// and the document is visible; pauses otherwise and resumes immediately when the gate
// opens again. Honest labels only — no invented data points.
import { api } from './api.js';
import { fmtBytes } from './ui.js';

const SAMPLES = 60;
const POLL_MS = 2000;

function meter(pct, label) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const cls = p >= 90 ? 'crit' : p >= 70 ? 'warn' : 'ok';
  return `<div class="mtr" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p)}" aria-label="${label}"><span class="mtr-fill ${cls}" style="width:${p}%"></span></div>`;
}

function sparkline(samples, { fixedMax = null } = {}) {
  const n = SAMPLES;
  const arr = samples.slice(-n);
  const max = fixedMax !== null ? fixedMax : Math.max(1, ...arr) * 1.15;
  const pts = arr.map((v, i) => {
    const x = arr.length === 1 ? 120 : (i / (n - 1)) * 120;
    const y = 30 - Math.max(0, Math.min(1, v / max)) * 28;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return `<svg class="spark" viewBox="0 0 120 32" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}

// Before 2 real samples exist: calm placeholder (dashed baseline + caption) instead of an empty chart area.
function sparkMarkup(samples, opts) {
  if (samples.slice(-SAMPLES).length < 2) {
    return '<div class="spark-ph"><span class="spark-ph-cap">รอข้อมูล ~2 วิ</span></div>';
  }
  return sparkline(samples, opts);
}

function buildCards(root) {
  const grid = root.querySelector('[data-el=grid]');
  grid.innerHTML = `
    <section class="sys-card" data-card="cpu">
      <h4>CPU</h4>
      <div class="sys-big" data-el="cpu-big">—</div>
      ${meter(0, 'CPU utilisation')}
      <div class="spark-box" data-el="cpu-spark">${sparkMarkup([], { fixedMax: 100 })}</div>
      <div class="sys-sub" data-el="cpu-sub"></div>
      <div class="sys-cores" data-el="cpu-cores"></div>
    </section>
    <section class="sys-card" data-card="mem">
      <h4>Memory</h4>
      <div class="sys-big" data-el="mem-big">—</div>
      ${meter(0, 'Memory used')}
      <div class="spark-box" data-el="mem-spark">${sparkMarkup([], { fixedMax: 100 })}</div>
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

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const LABELS = {
  images: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', documents: 'เอกสาร', text: 'ข้อความ/โค้ด', archives: 'ไฟล์บีบอัด', other: 'อื่น ๆ', trash: 'Trash',
};
const ORDER = ['images', 'video', 'audio', 'documents', 'text', 'archives', 'other', 'trash'];
const COLORS = { images: '#006BFF', video: '#8E5BD9', audio: '#2FA36B', documents: '#E06D2A', text: '#FF9F5A', archives: '#D64545', other: '#7C705F', trash: '#B7A78F' };

/**
 * A pane controller owned by the Settings window. Keeps samples/status/storage across
 * pane switches; polling is gated on `active && window focused && document visible`.
 */
export function createSystemPane() {
  const st = {
    samples: { cpu: [], mem: [] },
    tickCount: 0,
    storage: null,
    status: null,
    mounted: false,
    active: false,
    closed: false,
    ticking: false,
    timer: null,
    host: null,
    win: null,
  };

  const el = (name) => (st.host ? st.host.querySelector(`[data-el="${name}"]`) : null);

  function canPoll() {
    if (st.closed || !st.active || !st.mounted || !st.win) return false;
    if (st.win.minimized || st.win.el.classList.contains('minimized')) return false;
    if (!st.win.el.classList.contains('focused')) return false;
    return document.visibilityState === 'visible';
  }

  function sync() {
    const want = canPoll();
    if (want && !st.timer) {
      st.timer = setInterval(() => { tick(false); }, POLL_MS);
      tick(true);
    } else if (!want && st.timer) {
      clearInterval(st.timer);
      st.timer = null;
    }
  }

  function renderStorage(status) {
    const host = el('storage');
    if (!host) return;
    const used = status.storage.usedBytes;
    const quota = status.storage.quotaBytes;
    const pct = quota ? (used / quota) * 100 : 0;
    const fsInfo = status.storage.runtimeFs;
    const fsPct = fsInfo && fsInfo.totalBytes ? ((fsInfo.totalBytes - fsInfo.availableBytes) / fsInfo.totalBytes) * 100 : null;
    host.innerHTML = `
      <div class="st-row">
        <div class="st-lab">Workspace quota <span class="muted">(virtual workspace v:/ — ${status.storage.quotaBasis})</span></div>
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
        <div class="st-val">${status.trash ? `${status.trash.files} item${status.trash.files === 1 ? '' : 's'} · ${fmtBytes(status.trash.bytes)}` : '—'}</div>
      </div>
      <div class="muted st-captured">captured ${new Date(status.ts).toLocaleString('th-TH')} · workspace, runtime disk and host disk are three different numbers</div>`;
  }

  function renderBreakdown(bd) {
    const host = el('breakdown');
    if (!host) return;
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
    const largest = (bd.largest || []).map((f) => `<div class="bk-file"><span class="bk-fname">${escapeHtml(f.name)}</span><span class="muted">${escapeHtml(f.path)}</span><span class="bk-fsize">${fmtBytes(f.size)}</span></div>`).join('');
    host.innerHTML = `
      <h4>Storage breakdown <span class="muted">· captured ${new Date(bd.capturedAt).toLocaleTimeString('th-TH')} · quota used ${fmtBytes(bd.usedBytes)} (includes Trash ${fmtBytes(bd.trashBytes || (cats.get('trash')?.bytes || 0))}) — segments sum to quota usage</span></h4>
      <div class="bk-bar" role="img" aria-label="Storage breakdown by type">${bar || '<span class="bk-empty">workspace ว่าง</span>'}</div>
      <div class="bk-legend">${legend}</div>
      ${largest ? `<h5>ไฟล์ใหญ่สุด</h5><div class="bk-files">${largest}</div>` : ''}
      <p class="muted set-note sys-note">ตัวเลขชุดเดียวกับ /api/storage — quota · runtime disk และ host disk คนละตัวเลข</p>`;
  }

  function renderStatus(s) {
    const root = st.host;
    if (!root) return;
    const cap = new Date(s.ts);
    el('updated').textContent = `อัปเดต ${cap.toLocaleTimeString('th-TH')}`;
    el('src').textContent = `source: /proc + statfs · ${s.cpu.cores} cores`;

    // CPU
    const cpuPct = s.cpu.percent;
    const cpuBig = el('cpu-big');
    cpuBig.textContent = typeof cpuPct === 'number' ? `${cpuPct}%` : 'Not available yet';
    const cpuCard = root.querySelector('[data-card=cpu]');
    cpuCard.querySelector('.mtr').outerHTML = typeof cpuPct === 'number' ? meter(cpuPct, 'CPU utilisation') : meter(0, 'CPU utilisation');
    el('cpu-spark').innerHTML = sparkMarkup(st.samples.cpu, { fixedMax: 100 });
    const load = s.cpu.load || [0, 0, 0];
    el('cpu-sub').textContent = `load ${load.map((x) => x.toFixed(2)).join(' / ')} (${s.cpu.cores} cores — load scaled ÷${s.cpu.cores} = ${(load[0] / Math.max(1, s.cpu.cores)).toFixed(2)})`;
    const perCore = s.cpu.perCorePercent;
    el('cpu-cores').innerHTML = Array.isArray(perCore) && perCore.length
      ? perCore.map((p, i) => `<span class="core" title="core ${i}: ${p}%"><span class="core-fill ${p >= 90 ? 'crit' : p >= 70 ? 'warn' : 'ok'}" style="height:${Math.max(2, p)}%"></span></span>`).join('')
      : '';

    // Memory
    const mem = s.mem;
    const memPct = mem.totalBytes ? (mem.usedBytes / mem.totalBytes) * 100 : null;
    el('mem-big').textContent = memPct === null ? 'Not available' : `${fmtBytes(mem.usedBytes)} / ${fmtBytes(mem.totalBytes)} (${Math.round(memPct)}%)`;
    const memCard = root.querySelector('[data-card=mem]');
    memCard.querySelector('.mtr').outerHTML = memPct === null ? meter(0, 'Memory used') : meter(memPct, 'Memory used');
    el('mem-spark').innerHTML = sparkMarkup(st.samples.mem, { fixedMax: 100 });
    el('mem-sub').textContent = `buffers/cache ${fmtBytes(mem.buffersBytes + mem.cachedBytes)} · available ${fmtBytes(mem.availableBytes)} · swap ${fmtBytes(mem.swapTotalBytes - mem.swapFreeBytes)} / ${fmtBytes(mem.swapTotalBytes)}`;

    // Uptime (duration only — never a fake percentage)
    el('uptime').textContent = duration(s.uptimeSec);
    el('uptime-sub').textContent = `source: /proc/uptime · captured ${cap.toLocaleString('th-TH')}`;

    renderStorage(s);
  }

  async function tick(force) {
    if (st.closed || !st.mounted || st.ticking) return;
    if (!force && !canPoll()) return;
    st.ticking = true;
    try {
      let s;
      try { s = await api('/api/status'); } catch { return; }
      if (st.closed || !st.mounted) return;
      st.status = s;
      const cpuPct = s.cpu.percent;
      const memPct = s.mem.totalBytes ? (s.mem.usedBytes / s.mem.totalBytes) * 100 : null;
      if (typeof cpuPct === 'number') { st.samples.cpu.push(cpuPct); if (st.samples.cpu.length > SAMPLES) st.samples.cpu.shift(); }
      if (memPct !== null) { st.samples.mem.push(memPct); if (st.samples.mem.length > SAMPLES) st.samples.mem.shift(); }
      renderStatus(s);
      if (!st.storage || force || st.tickCount % 15 === 0) {
        try { st.storage = await api('/api/storage'); } catch { /* keep previous */ }
        if (st.closed || !st.mounted) return;
        if (st.storage) renderBreakdown(st.storage);
      }
      st.tickCount += 1;
    } finally {
      st.ticking = false;
    }
  }

  function mount(host, win) {
    st.host = host;
    st.win = win;
    st.mounted = true;
    st.closed = false;
    const root = document.createElement('div');
    root.className = 'sys';
    root.innerHTML = `
      <div class="sys-head">
        <span class="sys-src" data-el="src">source: /proc + statfs</span>
        <div class="sys-head-actions">
          <span class="chip" data-el="updated">—</span>
          <button type="button" class="btn" data-el="refresh">รีเฟรช</button>
        </div>
      </div>
      <div class="sys-grid" data-el="grid"></div>
      <div class="sys-breakdown" data-el="breakdown"></div>`;
    host.appendChild(root);
    st.host = root;
    root.querySelector('[data-el=refresh]').addEventListener('click', () => tick(true));
    buildCards(root);
    if (st.status) renderStatus(st.status);
    if (st.storage) renderBreakdown(st.storage);
  }

  function unmount() {
    st.active = false;
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    st.mounted = false;
    st.host = null;
  }

  function setActive(on) {
    st.active = !!on;
    sync();
  }

  function destroy() {
    st.closed = true;
    st.active = false;
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    st.mounted = false;
    st.host = null;
    st.win = null;
    window.removeEventListener('wm:change', sync);
    document.removeEventListener('visibilitychange', sync);
  }

  window.addEventListener('wm:change', sync);
  document.addEventListener('visibilitychange', sync);

  return { mount, unmount, setActive, destroy };
}
