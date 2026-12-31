// Settings app (appearance subset persisted server-side) + About.
import { openWindow } from './wm.js';
import { fmtBytes, toast } from './ui.js';
import { api, enc } from './api.js';

const THEMES = [['light', 'สว่าง'], ['dark', 'มืด'], ['auto', 'อัตโนมัติ']];
const DOCK_POS = [['bottom', 'ล่าง'], ['top', 'บน']];
const ACCENTS = ['#006BFF', '#E06D2A', '#2FA36B', '#8E5BD9', '#D64545'];

export function openSettingsWindow(ctx) {
  const root = document.createElement('div');
  root.className = 'set';
  render(root, ctx);
  window.__refreshSettings = () => render(root, ctx);
  const win = openWindow({ appId: 'settings', title: 'ตั้งค่า', width: 640, height: 560, minWidth: 320, minHeight: 240, singleton: true, content: root });
  return win;
}

function row(label, hint, control) {
  const r = document.createElement('div'); r.className = 'set-row';
  const l = document.createElement('div'); l.className = 'lbl';
  const t = document.createElement('span'); t.textContent = label;
  l.appendChild(t);
  if (hint) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = hint; l.appendChild(h); }
  r.append(l, control);
  return r;
}

function seg(options, current, onPick) {
  const el = document.createElement('div'); el.className = 'seg'; el.setAttribute('role', 'group');
  for (const [val, label] of options) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.setAttribute('aria-pressed', String(val === current));
    b.addEventListener('click', () => onPick(val));
    el.appendChild(b);
  }
  return el;
}

// Rendering replaces the whole settings pane; carry keyboard focus across the rebuild.
function focusPath(root, el) {
  const path = [];
  let n = el;
  while (n && n !== root) {
    const p = n.parentElement;
    if (!p) return null;
    path.unshift([...p.children].indexOf(n));
    n = p;
  }
  return n === root ? path : null;
}

function nodeAtPath(root, path) {
  let n = root;
  for (const i of path) { n = n.children[i]; if (!n) return null; }
  return n;
}

function render(root, ctx) {
  const active = document.activeElement;
  const fpath = active && root.contains(active) ? focusPath(root, active) : null;
  root.replaceChildren();
  const s = ctx.settings;
  const cfg = ctx.config;

  const h1 = document.createElement('h3'); h1.textContent = 'รูปลักษณะ';
  root.appendChild(h1);

  root.appendChild(row('ธีม', 'สว่าง / มืด / ตามระบบ', seg(THEMES, s.theme, (v) => ctx.updateSettings({ theme: v }))));

  // accent
  const accentWrap = document.createElement('div'); accentWrap.className = 'swatches';
  for (const hex of ACCENTS) {
    const b = document.createElement('button'); b.className = 'swatch'; b.style.background = hex;
    b.setAttribute('aria-pressed', String(s.accentColor.toUpperCase() === hex));
    b.setAttribute('aria-label', `สีหลัก ${hex}`);
    b.addEventListener('click', () => ctx.updateSettings({ accentColor: hex }));
    accentWrap.appendChild(b);
  }
  const hexInput = document.createElement('input'); hexInput.className = 'input accent-hex'; hexInput.value = s.accentColor; hexInput.placeholder = '#006BFF'; hexInput.setAttribute('aria-label', 'สีหลัก (hex)');
  hexInput.addEventListener('change', () => {
    const v = hexInput.value.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) { toast('สีต้องเป็นรูปแบบ #RRGGBB', { err: true }); hexInput.value = s.accentColor; return; }
    ctx.updateSettings({ accentColor: v.toUpperCase() });
  });
  accentWrap.appendChild(hexInput);
  root.appendChild(row('สีหลัก', 'accent colour (hex)', accentWrap));

  // wallpaper
  const wpWrap = document.createElement('div'); wpWrap.className = 'wallpapers';
  for (const wp of ctx.wallpapers) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'wallpaper-thumb';
    b.style.backgroundImage = `url(/assets/wallpapers/${wp}.svg)`;
    b.setAttribute('aria-label', `วอลเปเปอร์ ${wp}`);
    b.setAttribute('aria-pressed', String(s.wallpaper === wp));
    b.addEventListener('click', () => ctx.updateSettings({ wallpaper: wp }));
    wpWrap.appendChild(b);
  }
  const wpUrl = (w) => (typeof w === 'string' && w.startsWith('custom:')) ? `/api/wallpaper/file/${enc(w.slice(7))}` : `/assets/wallpapers/${w}.svg`;
  for (const cw of (ctx.customWallpapers || [])) {
    const wrap = document.createElement('span');
    wrap.className = 'wp-custom';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wallpaper-thumb';
    b.style.backgroundImage = `url(${wpUrl(`custom:${cw.id}`)})`;
    b.setAttribute('aria-label', `วอลเปเปอร์อัปโหลด ${cw.id}`);
    b.setAttribute('aria-pressed', String(s.wallpaper === `custom:${cw.id}`));
    b.addEventListener('click', () => ctx.updateSettings({ wallpaper: `custom:${cw.id}` }));
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'wp-del'; del.textContent = '×';
    del.setAttribute('aria-label', `ลบวอลเปเปอร์ ${cw.id}`);
    del.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      try {
        const res = await api(`/api/wallpaper/${cw.id}`, { method: 'DELETE' });
        if (res.wallpaper !== s.wallpaper) await ctx.updateSettings({ wallpaper: res.wallpaper });
        else ctx.updateSettings({});
        ctx.customWallpapers = (ctx.customWallpapers || []).filter((x) => x.id !== cw.id);
        toast('ลบวอลเปเปอร์แล้ว');
        if (window.__refreshSettings) window.__refreshSettings();
      } catch (e2) { toast(`ลบไม่สำเร็จ: ${e2.message}`, { err: true }); }
    });
    wrap.append(b, del);
    wpWrap.appendChild(wrap);
  }
  const upBtn = document.createElement('button');
  upBtn.type = 'button'; upBtn.className = 'wallpaper-upload'; upBtn.textContent = '+ อัปโหลด';
  upBtn.title = 'อัปโหลดรูป PNG/JPEG/WebP/GIF (ไม่เกิน 8 MiB) เป็นวอลเปเปอร์';
  const upInput = document.createElement('input');
  upInput.type = 'file'; upInput.accept = 'image/png,image/jpeg,image/webp,image/gif'; upInput.hidden = true;
  upBtn.addEventListener('click', () => upInput.click());
  upInput.addEventListener('change', async () => {
    const f = upInput.files && upInput.files[0];
    upInput.value = '';
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('รูปใหญ่เกิน 8 MiB', { err: true }); return; }
    try {
      const buf = await f.arrayBuffer();
      const res = await api('/api/wallpaper', { method: 'POST', raw: buf, headers: { 'Content-Type': f.type || 'application/octet-stream' } });
      ctx.customWallpapers = [...(ctx.customWallpapers || []), { id: res.id, size: res.size }];
      await ctx.updateSettings({ wallpaper: res.wallpaper });
      toast('อัปโหลดวอลเปเปอร์แล้ว');
    } catch (e3) { toast(`อัปโหลดไม่สำเร็จ: ${e3.message}`, { err: true }); }
  });
  wpWrap.append(upBtn, upInput);
  root.appendChild(row('วอลเปเปอร์', 'bundled presets (svg) + รูปที่อัปโหลดเอง (≤ 8 MiB)', wpWrap));

  // font size
  const fsWrap = document.createElement('div'); fsWrap.className = 'set-range';
  const fsVal = document.createElement('span'); fsVal.className = 'chip'; fsVal.textContent = `${Math.round(s.fontSizeScale * 100)}%`;
  const range = document.createElement('input'); range.type = 'range'; range.className = 'slider'; range.min = '0.85'; range.max = '1.3'; range.step = '0.05'; range.value = String(s.fontSizeScale);
  range.setAttribute('aria-label', 'ขนาดตัวอักษร');
  range.addEventListener('input', () => { fsVal.textContent = `${Math.round(Number(range.value) * 100)}%`; ctx.previewSettings({ fontSizeScale: Number(range.value) }); });
  range.addEventListener('change', () => ctx.updateSettings({ fontSizeScale: Number(range.value) }));
  fsWrap.append(range, fsVal);
  root.appendChild(row('ขนาดตัวอักษร', '0.85–1.30 (ทั้ง shell)', fsWrap));

  // animations
  const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'switch'; sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(s.windowAnimations)); sw.setAttribute('aria-label', 'แอนิเมชันหน้าต่าง');
  sw.addEventListener('click', () => ctx.updateSettings({ windowAnimations: !s.windowAnimations }));
  root.appendChild(row('แอนิเมชันหน้าต่าง', 'ปิดได้ (และปิดเองเมื่อ prefers-reduced-motion)', sw));

  root.appendChild(row('ตำแหน่ง dock', 'ล่างหรือบน', seg(DOCK_POS, s.dockPosition, (v) => ctx.updateSettings({ dockPosition: v }))));

  function switchRow(label, hint, key) {
    const sw = document.createElement('button');
    sw.type = 'button'; sw.className = 'switch'; sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!s[key])); sw.setAttribute('aria-label', label);
    sw.addEventListener('click', () => ctx.updateSettings({ [key]: !s[key] }));
    return row(label, hint, sw);
  }

  // ---- Editor ----
  const hEd = document.createElement('h3'); hEd.textContent = 'เอดิเตอร์'; root.appendChild(hEd);
  root.appendChild(switchRow('Vim mode', 'ค่าเริ่มต้นเปิด (Normal / Insert / Visual, :w :q :wq)', 'editorVimMode'));
  root.appendChild(switchRow('ตัดบรรทัดอัตโนมัติ', 'word wrap', 'editorWordWrap'));
  root.appendChild(switchRow('Minimap', 'แผนที่ไฟล์ด้านขวา', 'editorMinimap'));
  root.appendChild(row('ขนาด tab', 'ช่องว่างย่อหน้า', seg([[2, '2'], [4, '4'], [8, '8']], s.editorTabSize, (v) => ctx.updateSettings({ editorTabSize: v }))));

  // ---- Terminal ----
  const hTerm = document.createElement('h3'); hTerm.textContent = 'เทอร์มินัล'; root.appendChild(hTerm);
  const tWrap = document.createElement('div'); tWrap.className = 'set-range';
  const tVal = document.createElement('span'); tVal.className = 'chip'; tVal.textContent = `${s.terminalFontSize}px`;
  const tRange = document.createElement('input'); tRange.type = 'range'; tRange.className = 'slider'; tRange.min = '10'; tRange.max = '24'; tRange.step = '1'; tRange.value = String(s.terminalFontSize);
  tRange.setAttribute('aria-label', 'ขนาดตัวอักษรเทอร์มินัล');
  tRange.addEventListener('input', () => { tVal.textContent = `${tRange.value}px`; });
  tRange.addEventListener('change', () => ctx.updateSettings({ terminalFontSize: Number(tRange.value) }));
  tWrap.append(tRange, tVal);
  root.appendChild(row('ขนาดตัวอักษร', '10–24 px (เทอร์มินัลเป็นภาษาอังกฤษเสมอ ไม่เปลี่ยนตามภาษา UI)', tWrap));
  root.appendChild(switchRow('แถบคำสั่งลัด', 'quick-command chips', 'terminalChips'));

  // ---- Storage (synced with the System app: same /api/storage numbers) ----
  const hSt = document.createElement('h3'); hSt.textContent = 'พื้นที่เก็บข้อมูล';
  root.appendChild(hSt);
  const stBox = document.createElement('div'); stBox.className = 'set-storage'; stBox.textContent = 'กำลังโหลด…';
  root.appendChild(stBox);
  fillStorage(stBox, ctx);

  const hAud = document.createElement('h3'); hAud.textContent = 'Audit log';
  root.appendChild(hAud);
  const audBox = document.createElement('div'); audBox.className = 'set-audit';
  root.appendChild(audBox);
  fillAudit(audBox);

  // ---- App registry (Settings → About: manifest-plus-component apps) ----
  const hReg = document.createElement('h3'); hReg.textContent = 'แอปในระบบ (registry)';
  root.appendChild(hReg);
  const regBox = document.createElement('div'); regBox.className = 'set-registry';
  for (const app of (ctx.apps || [])) {
    const card = document.createElement('div'); card.className = 'reg-card';
    const hd = document.createElement('div'); hd.className = 'reg-head';
    const nm = document.createElement('strong'); nm.textContent = app.name || app.id;
    const idEl = document.createElement('code'); idEl.textContent = app.id;
    hd.append(nm, idEl);
    const meta = document.createElement('div'); meta.className = 'reg-meta';
    const bits = [
      app.singleton ? 'singleton' : 'multi-window',
      `default ${app.width || '—'}×${app.height || '—'}`,
      `min ${app.minWidth || '—'}×${app.minHeight || '—'}`,
      (app.opensFileTypes && app.opensFileTypes.length) ? `opens: ${app.opensFileTypes.join(', ')}` : 'opens: —',
    ];
    meta.textContent = bits.join(' · ');
    card.append(hd, meta);
    regBox.appendChild(card);
  }
  const regNote = document.createElement('p'); regNote.className = 'muted set-note';
  regNote.textContent = 'แต่ละแอป = manifest (id · name · icon · singleton · sizes · fileTypes) + component — เพิ่มแอปใหม่ได้โดยไม่แก้ shell';
  regBox.appendChild(regNote);
  root.appendChild(regBox);

  // About
  const h2 = document.createElement('h3'); h2.textContent = 'เกี่ยวกับ';
  root.appendChild(h2);
  const about = document.createElement('div');
  about.className = 'set-about';
  const lines = [
    `${cfg.osName} · v${cfg.version} · build guide/spec 1.0.0`,
    `assistant: ${cfg.assistantName} · owner: ${cfg.userDisplayName}`,
    `quota basis: ${cfg.workspaceQuotaBasis} (${cfg.workspaceQuotaBytes} bytes)`,
    'นี่คือ "Muse Space" แบบ standalone ที่สร้างบนเครื่องจริง ไม่ใช่ SSH ไม่ใช่ shell',
    `apps: ${(ctx.apps || []).map((a) => a.name).join(' · ')}`,
    'host read-only: ไม่มี — runtime นี้ไม่เปิดเผย host directory (host:/ รายงานว่า Not available)',
    'editor: Monaco 0.58 + monaco-vim bundle local (/vendor/editor/) — workers จริง (editor, ts, json, css, html) ไม่มี CDN และไม่มี importScripts bootstrap',
    'terminal: allowlist ภาษาอังกฤษล้วน ไม่มี shell · rm/rmdir ย้ายเข้า Trash (กู้คืนได้ที่ Files → Trash · นับรวมใน quota)',
    'Phase 4: Trash UI (กู้คืน/ลบถาวร/ล้าง Trash · นับรวมใน quota), download, ZIP export (stored — ไม่บีบอัด · 256 MiB/2,000 entries) + ZIP listing, Markdown preview (sanitised · รูปเป็น placeholder), video/audio player, app registry',
    'ZIP export เขียนแบบ stored (method 0) — ขนาด archive = ขนาดไฟล์รวม ไม่มีการบีบอัด',
    'platform limits: host:/ ไม่มี · 1 path = 1 tab ใน Editor · ZIP stored (ไม่บีบอัด) · Markdown ไม่โหลดรูปภาพ',
    'layout restore: เปิด (Files/Terminal/Editor — คืนเฉพาะข้อมูลที่บันทึกแล้ว ไม่คืนฉบับร่างเป็นไฟล์บันทึก)',
  ];
  for (const ln of lines) { const p = document.createElement('p'); p.textContent = ln; about.appendChild(p); }
  root.appendChild(about);
  if (fpath) { const el = nodeAtPath(root, fpath); if (el && typeof el.focus === 'function') el.focus({ preventScroll: true }); }
}

// ---------- Storage panel (numbers come from /api/storage — same source as System) ----------
const BK_LABELS = { images: 'รูปภาพ', video: 'วิดีโอ', audio: 'เสียง', documents: 'เอกสาร', text: 'ข้อความ/โค้ด', archives: 'ไฟล์บีบอัด', other: 'อื่น ๆ', trash: 'Trash' };
const BK_ORDER = ['images', 'video', 'audio', 'documents', 'text', 'archives', 'other', 'trash'];
const BK_COLORS = { images: '#006BFF', video: '#8E5BD9', audio: '#2FA36B', documents: '#E06D2A', text: '#FF9F5A', archives: '#D64545', other: '#7C705F', trash: '#B7A78F' };

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function ftime(iso) {
  try { return new Date(iso).toLocaleString('th-TH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
}

async function fillStorage(box, ctx) {
  try {
    const bd = await api('/api/storage');
    const cats = new Map((bd.categories || []).map((c) => [c.key, c]));
    const total = bd.usedBytes; // quota usage includes Trash bytes
    const pct = bd.quotaBytes ? (bd.usedBytes / bd.quotaBytes) * 100 : 0;
    const cls = pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : 'ok';
    const segs = BK_ORDER.map((k) => ({ key: k, ...(cats.get(k) || { bytes: 0, files: 0 }) })).filter((c) => c.bytes > 0);
    const bar = segs.map((c) => `<span class="bk-seg" style="width:${total ? (c.bytes / total) * 100 : 0}%;background:${BK_COLORS[c.key]}" title="${BK_LABELS[c.key]}"></span>`).join('');
    const legend = BK_ORDER.map((k) => {
      const c = cats.get(k) || { bytes: 0, files: 0 };
      const p = total ? (c.bytes / total) * 100 : 0;
      return `<div class="bk-item"><span class="bk-dot" style="background:${BK_COLORS[k]}"></span><span class="bk-name">${BK_LABELS[k]}</span><span class="bk-count">${c.files} ไฟล์</span><span class="bk-val">${fmtBytes(c.bytes)}</span><span class="bk-pct">${c.bytes > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%`}</span></div>`;
    }).join('');
    const largest = (bd.largest || []).map((f) => `<div class="bk-file"><span class="bk-fname">${esc(f.name)}</span><span class="muted">${esc(f.path)}</span><span class="bk-fsize">${fmtBytes(f.size)}</span></div>`).join('');
    box.innerHTML = `
      <div class="set-line"><span>quota</span><strong>${fmtBytes(bd.usedBytes)} / ${fmtBytes(bd.quotaBytes)} (${pct.toFixed(2)}%)</strong></div>
      <div class="mtr" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="Workspace quota used"><span class="mtr-fill ${cls}" style="width:${Math.max(0, Math.min(100, pct))}%"></span></div>
      <div class="muted set-note">basis: ${esc(bd.quotaBasis)} · includes Trash (${fmtBytes(bd.trashBytes || (cats.get('trash') || {}).bytes || 0)}) · ${bd.runtimeFs ? `runtime fs ${esc(bd.runtimeFs.path)} ${fmtBytes(bd.runtimeFs.totalBytes)} total / ${fmtBytes(bd.runtimeFs.availableBytes)} available` : 'runtime filesystem not measured'} · captured ${esc(ftime(bd.capturedAt))}</div>
      <div class="bk-bar" role="img" aria-label="Storage breakdown by type">${bar || '<span class="bk-empty">workspace ว่าง</span>'}</div>
      <div class="bk-legend">${legend}</div>
      ${largest ? `<h5>ไฟล์ใหญ่สุด</h5><div class="bk-files">${largest}</div>` : ''}
      <div class="muted set-note">ตัวเลขชุดเดียวกับแอป System (/api/storage) — quota, runtime disk และ host disk คนละตัวเลข</div>`;
  } catch (e) {
    box.textContent = `โหลด Storage ไม่สำเร็จ: ${e.message}`;
  }
}

// ---------- Audit log viewer ----------
let auditLimit = 50;
async function fillAudit(box) {
  // Reuse the controls across refreshes so changing the limit does not drop focus.
  let bar = box.querySelector('.set-audit-bar');
  let list = box.querySelector('.set-audit-list');
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'set-audit-bar';
    const sel = document.createElement('select');
    sel.className = 'input'; sel.setAttribute('aria-label', 'จำนวน audit entries');
    for (const n of [50, 200, 500]) {
      const o = document.createElement('option'); o.value = String(n); o.textContent = `ล่าสุด ${n}`; if (n === auditLimit) o.selected = true; sel.appendChild(o);
    }
    sel.addEventListener('change', () => { auditLimit = Number(sel.value); fillAudit(box); });
    const ref = document.createElement('button');
    ref.type = 'button'; ref.className = 'btn'; ref.textContent = 'รีเฟรช';
    ref.addEventListener('click', () => fillAudit(box));
    bar.append(sel, ref);
    box.appendChild(bar);
  }
  if (!list) {
    list = document.createElement('div');
    list.className = 'set-audit-list';
    box.appendChild(list);
  }
  list.textContent = 'กำลังโหลด…';
  try {
    const data = await api(`/api/audit?limit=${auditLimit}`);
    list.replaceChildren();
    const entries = data.entries || [];
    if (!entries.length) { list.textContent = 'ยังไม่มีรายการ'; return; }
    for (const e of entries.slice().reverse()) {
      const r = document.createElement('div');
      r.className = 'aud-row ' + (e.result === 'ok' ? 'ok' : 'rej');
      const t = document.createElement('span'); t.className = 'aud-time'; t.textContent = ftime(e.ts);
      const a = document.createElement('span'); a.className = 'aud-act'; a.textContent = e.action;
      const tg = document.createElement('span'); tg.className = 'aud-target'; tg.textContent = e.target || '';
      const rs = document.createElement('span'); rs.className = 'aud-res';
      const rb = document.createElement('strong'); rb.className = 'aud-result'; rb.textContent = e.result;
      rs.appendChild(rb);
      if (e.note) { const nt = document.createElement('span'); nt.className = 'aud-note'; nt.textContent = `· ${e.note}`; rs.appendChild(nt); }
      r.append(t, a, tg, rs);
      list.appendChild(r);
    }
  } catch (e) { list.textContent = `โหลด audit ไม่สำเร็จ: ${e.message}`; }
}
