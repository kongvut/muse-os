// Settings app (appearance subset persisted server-side) + About.
import { openWindow } from './wm.js';
import { toast } from './ui.js';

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

function render(root, ctx) {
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
  const hexInput = document.createElement('input'); hexInput.className = 'input'; hexInput.style.width = '96px'; hexInput.value = s.accentColor; hexInput.placeholder = '#006BFF'; hexInput.setAttribute('aria-label', 'สีหลัก (hex)');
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
  root.appendChild(row('วอลเปเปอร์', 'bundled presets (svg)', wpWrap));

  // font size
  const fsWrap = document.createElement('div'); fsWrap.style.cssText = 'display:flex;align-items:center;gap:8px;';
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
  const tWrap = document.createElement('div'); tWrap.style.cssText = 'display:flex;align-items:center;gap:8px;';
  const tVal = document.createElement('span'); tVal.className = 'chip'; tVal.textContent = `${s.terminalFontSize}px`;
  const tRange = document.createElement('input'); tRange.type = 'range'; tRange.className = 'slider'; tRange.min = '10'; tRange.max = '24'; tRange.step = '1'; tRange.value = String(s.terminalFontSize);
  tRange.setAttribute('aria-label', 'ขนาดตัวอักษรเทอร์มินัล');
  tRange.addEventListener('input', () => { tVal.textContent = `${tRange.value}px`; });
  tRange.addEventListener('change', () => ctx.updateSettings({ terminalFontSize: Number(tRange.value) }));
  tWrap.append(tRange, tVal);
  root.appendChild(row('ขนาดตัวอักษร', '10–24 px (เทอร์มินัลเป็นภาษาอังกฤษเสมอ ไม่เปลี่ยนตามภาษา UI)', tWrap));
  root.appendChild(switchRow('แถบคำสั่งลัด', 'quick-command chips', 'terminalChips'));

  // About
  const h2 = document.createElement('h3'); h2.textContent = 'เกี่ยวกับ';
  root.appendChild(h2);
  const about = document.createElement('div');
  about.style.cssText = 'font-size:.8rem;line-height:1.6;color:var(--muted);';
  const lines = [
    `${cfg.osName} · v${cfg.version} · build guide/spec 1.0.0`,
    `assistant: ${cfg.assistantName} · owner: ${cfg.userDisplayName}`,
    `quota basis: ${cfg.workspaceQuotaBasis} (${cfg.workspaceQuotaBytes} bytes)`,
    'นี่คือ "Muse Space" แบบ standalone ที่สร้างบนเครื่องจริง ไม่ใช่ SSH ไม่ใช่ shell',
    `apps: ${(ctx.apps || []).map((a) => a.name).join(' · ')}`,
    'host read-only: ไม่มี — runtime นี้ไม่เปิดเผย host directory (host:/ รายงานว่า Not available)',
    'editor: Monaco 0.58 + monaco-vim bundle local (/vendor/editor/) — workers จริง (editor, ts, json, css, html) ไม่มี CDN และไม่มี importScripts bootstrap',
    'terminal: allowlist ภาษาอังกฤษล้วน ไม่มี shell · rm/rmdir ย้ายเข้า Trash (ยังไม่มี UI Trash — Phase 4)',
    'Phase 2: เพิ่ม Terminal + Editor — ยังไม่มี Trash/Download/ZIP/Markdown preview/registry UI (Phase 4) · System charts (Phase 3)',
  ];
  for (const ln of lines) { const p = document.createElement('p'); p.style.margin = '0 0 4px'; p.textContent = ln; about.appendChild(p); }
  root.appendChild(about);
}
