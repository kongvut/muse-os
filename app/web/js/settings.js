// Settings app: macOS-style sidebar + detail pane. Appearance/editor/terminal controls,
// the merged ระบบ (System) pane, storage breakdown, audit viewer, app registry and About.
import { openWindow, findWindow } from './wm.js';
import { toast } from './ui.js';
import { api, enc } from './api.js';
import { svgGlyph } from './icons.js';
import { createSystemPane } from './system.js';

const PANE_KEY = 'muse-settings-pane';
const THEMES = [['light', 'สว่าง'], ['dark', 'มืด'], ['auto', 'อัตโนมัติ']];
const DOCK_POS = [['bottom', 'ล่าง'], ['top', 'บน']];
const ACCENTS = ['#006BFF', '#E06D2A', '#2FA36B', '#8E5BD9', '#D64545'];
const AUDIT_HINT = 'บันทึกการกระทำของเจ้าของ (action · target · result) — ไม่เก็บเนื้อหาไฟล์';

let activeCtrl = null;

const paneSvg = (path) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const PANE_ICONS = {
  appearance: paneSvg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.2 5.2l1.8 1.8M17 17l1.8 1.8M18.8 5.2 17 7M7 17l-1.8 1.8"/>'),
  editor: paneSvg('<path d="M8.5 6 3.5 12l5 6M15.5 6l5 6-5 6M13.5 4l-3 16"/>'),
  terminal: paneSvg('<path d="M4 7.5l4.5 4.5L4 16.5M11.5 17H20"/>'),
  system: paneSvg('<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 14l4-4"/>'),
  audit: paneSvg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none"/>'),
  registry: paneSvg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>'),
  about: paneSvg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6h.01"/>'),
};

function mk(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60;
  if (d) return `${d} วัน ${h} ชม. ${m} นาที`;
  if (h) return `${h} ชม. ${m} นาที`;
  if (m) return `${m} นาที ${s} วินาที`;
  return `${s} วินาที`;
}

// navigator.clipboard where available; textarea + execCommand fallback for non-secure contexts.
async function copyPlain(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to legacy copy */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

const GROUPS = [
  { key: 'general', label: 'ทั่วไป' },
  { key: 'system', label: 'ระบบ' },
];
const PANES = [
  { id: 'appearance', label: 'รูปลักษณะ', group: 'general', icon: 'appearance' },
  { id: 'editor', label: 'เอดิเตอร์', group: 'general', icon: 'editor' },
  { id: 'terminal', label: 'เทอร์มินัล', group: 'general', icon: 'terminal' },
  { id: 'system', label: 'ระบบ', group: 'system', icon: 'system' },
  { id: 'audit', label: 'บันทึกกิจกรรม', group: 'system', icon: 'audit' },
  { id: 'registry', label: 'แอปในระบบ', group: 'system', icon: 'registry' },
  { id: 'about', label: 'เกี่ยวกับ', group: 'system', icon: 'about' },
];

export function openSettingsWindow(ctx, opts = {}) {
  const existing = findWindow('settings');
  if (existing && activeCtrl && activeCtrl.win === existing) {
    if (opts.pane) activeCtrl.showPane(opts.pane, { focusPane: true });
    existing.restore();
    existing.focus();
    return existing;
  }

  const root = document.createElement('div');
  root.className = 'set';
  root.innerHTML = `
    <div class="set-shell">
      <aside class="set-side">
        <div class="set-search-wrap">
          <span class="set-search-ico" aria-hidden="true">${svgGlyph.search}</span>
          <input class="input set-search" type="search" data-el="search" placeholder="ค้นหาการตั้งค่า…" aria-label="ค้นหาหมวดการตั้งค่า" autocomplete="off">
        </div>
        <nav class="set-nav" data-el="nav" aria-label="หมวดการตั้งค่า"></nav>
        <p class="set-noresult" data-el="noresult" hidden>ไม่พบหมวดที่ค้นหา</p>
      </aside>
      <section class="set-detail" data-el="detail" tabindex="-1" aria-labelledby="set-pane-title">
        <header class="set-pane-head"><h2 class="set-pane-title" id="set-pane-title" data-el="paneTitle"></h2></header>
        <div class="set-pane-body" data-el="paneBody"></div>
      </section>
    </div>`;

  const nav = root.querySelector('[data-el=nav]');
  const search = root.querySelector('[data-el=search]');
  const noresult = root.querySelector('[data-el=noresult]');
  const detail = root.querySelector('[data-el=detail]');
  const paneTitle = root.querySelector('[data-el=paneTitle]');
  const paneBody = root.querySelector('[data-el=paneBody]');

  const buttons = [];
  const groupEls = [];
  for (const g of GROUPS) {
    const grp = document.createElement('div');
    grp.className = 'set-group';
    grp.setAttribute('role', 'group');
    const titleId = `set-group-${g.key}`;
    grp.setAttribute('aria-labelledby', titleId);
    const title = document.createElement('div');
    title.className = 'set-group-title'; title.id = titleId; title.textContent = g.label;
    grp.appendChild(title);
    for (const p of PANES.filter((x) => x.group === g.key)) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'set-item'; b.dataset.pane = p.id; b.dataset.label = p.label;
      b.tabIndex = -1;
      b.innerHTML = `<span class="set-ico" aria-hidden="true">${PANE_ICONS[p.icon]}</span><span class="set-lab"></span>`;
      b.querySelector('.set-lab').textContent = p.label;
      b.addEventListener('click', () => showPane(p.id, { focusPane: true }));
      b.addEventListener('focus', () => setRoving(p.id));
      grp.appendChild(b);
      buttons.push(b);
    }
    nav.appendChild(grp);
    groupEls.push(grp);
  }

  let rovingId = '';
  function setRoving(id) {
    rovingId = id;
    for (const b of buttons) b.tabIndex = b.dataset.pane === id ? 0 : -1;
  }

  nav.addEventListener('keydown', (ev) => {
    const cur = ev.target.closest ? ev.target.closest('.set-item') : null;
    if (!cur) return;
    const items = buttons.filter((b) => !b.hidden);
    const i = items.indexOf(cur);
    if (i < 0) return;
    let next = null;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = items[(i + 1) % items.length];
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = items[(i - 1 + items.length) % items.length];
    else if (ev.key === 'Home') next = items[0];
    else if (ev.key === 'End') next = items[items.length - 1];
    if (!next) return;
    ev.preventDefault();
    next.focus();
  });

  function applyFilter() {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const b of buttons) {
      const hit = !q || b.dataset.label.toLowerCase().includes(q);
      b.hidden = !hit;
      if (hit) shown += 1;
    }
    for (const grp of groupEls) grp.hidden = ![...grp.querySelectorAll('.set-item')].some((b) => !b.hidden);
    noresult.hidden = shown > 0;
    const vis = buttons.filter((b) => !b.hidden);
    const keep = vis.find((b) => b.dataset.pane === rovingId) || vis.find((b) => b.dataset.pane === activeId) || vis[0];
    setRoving(keep ? keep.dataset.pane : '');
  }
  search.addEventListener('input', applyFilter);
  search.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowDown') return;
    const first = buttons.find((b) => !b.hidden);
    if (first) { ev.preventDefault(); first.focus(); }
  });

  // ---- panes ----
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

  function switchRow(label, hint, key) {
    const sw = document.createElement('button');
    sw.type = 'button'; sw.className = 'switch'; sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!ctx.settings[key])); sw.setAttribute('aria-label', label);
    sw.addEventListener('click', () => ctx.updateSettings({ [key]: !ctx.settings[key] }));
    return row(label, hint, sw);
  }

  function buildAppearance(body) {
    const s = ctx.settings;
    body.appendChild(row('ธีม', 'สว่าง / มืด / ตามระบบ', seg(THEMES, s.theme, (v) => ctx.updateSettings({ theme: v }))));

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
    body.appendChild(row('สีหลัก', 'accent colour (hex)', accentWrap));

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
    body.appendChild(row('วอลเปเปอร์', 'bundled presets (svg) + รูปที่อัปโหลดเอง (≤ 8 MiB)', wpWrap));

    // font size
    const fsWrap = document.createElement('div'); fsWrap.className = 'set-range';
    const fsVal = document.createElement('span'); fsVal.className = 'chip'; fsVal.textContent = `${Math.round(s.fontSizeScale * 100)}%`;
    const range = document.createElement('input'); range.type = 'range'; range.className = 'slider'; range.min = '0.85'; range.max = '1.3'; range.step = '0.05'; range.value = String(s.fontSizeScale);
    range.setAttribute('aria-label', 'ขนาดตัวอักษร');
    range.addEventListener('input', () => { fsVal.textContent = `${Math.round(Number(range.value) * 100)}%`; ctx.previewSettings({ fontSizeScale: Number(range.value) }); });
    range.addEventListener('change', () => ctx.updateSettings({ fontSizeScale: Number(range.value) }));
    fsWrap.append(range, fsVal);
    body.appendChild(row('ขนาดตัวอักษร', '0.85–1.30 (ทั้ง shell)', fsWrap));

    // animations
    body.appendChild(switchRow('แอนิเมชันหน้าต่าง', 'ปิดได้ (และปิดเองเมื่อ prefers-reduced-motion)', 'windowAnimations'));
    body.appendChild(row('ตำแหน่ง dock', 'ล่างหรือบน', seg(DOCK_POS, s.dockPosition, (v) => ctx.updateSettings({ dockPosition: v }))));
  }

  function buildEditor(body) {
    body.appendChild(switchRow('Vim mode', 'ค่าเริ่มต้นเปิด (Normal / Insert / Visual, :w :q :wq)', 'editorVimMode'));
    body.appendChild(switchRow('ตัดบรรทัดอัตโนมัติ', 'word wrap', 'editorWordWrap'));
    body.appendChild(switchRow('Minimap', 'แผนที่ไฟล์ด้านขวา', 'editorMinimap'));
    body.appendChild(row('ขนาด tab', 'ช่องว่างย่อหน้า', seg([[2, '2'], [4, '4'], [8, '8']], ctx.settings.editorTabSize, (v) => ctx.updateSettings({ editorTabSize: v }))));
  }

  function buildTerminal(body) {
    const s = ctx.settings;
    const hostInput = document.createElement('input');
    hostInput.type = 'text';
    hostInput.className = 'input terminal-host-input';
    hostInput.value = s.terminalHost || '';
    hostInput.placeholder = String(ctx.config.assistantName || 'assistant').toLowerCase().replace(/\s+/g, '');
    hostInput.spellcheck = false;
    hostInput.setAttribute('autocomplete', 'off');
    hostInput.setAttribute('autocapitalize', 'off');
    hostInput.setAttribute('aria-label', 'ชื่อโฮสต์ในเทอร์มินัล');
    hostInput.addEventListener('change', () => {
      const v = hostInput.value;
      if (v !== '' && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(v)) {
        toast('ชื่อโฮสต์ใช้ได้เฉพาะ a-z 0-9 และ - (1–32 ตัว เริ่มด้วย a-z หรือ 0-9) หรือเว้นว่าง', { err: true });
        hostInput.value = s.terminalHost || '';
        return;
      }
      ctx.updateSettings({ terminalHost: v });
    });
    body.appendChild(row('ชื่อโฮสต์ในเทอร์มินัล', 'a-z 0-9 - (1–32 ตัว) · เว้นว่าง = ใช้ชื่อ assistant', hostInput));
    const tWrap = document.createElement('div'); tWrap.className = 'set-range';
    const tVal = document.createElement('span'); tVal.className = 'chip'; tVal.textContent = `${s.terminalFontSize}px`;
    const tRange = document.createElement('input'); tRange.type = 'range'; tRange.className = 'slider'; tRange.min = '10'; tRange.max = '24'; tRange.step = '1'; tRange.value = String(s.terminalFontSize);
    tRange.setAttribute('aria-label', 'ขนาดตัวอักษรเทอร์มินัล');
    tRange.addEventListener('input', () => { tVal.textContent = `${tRange.value}px`; });
    tRange.addEventListener('change', () => ctx.updateSettings({ terminalFontSize: Number(tRange.value) }));
    tWrap.append(tRange, tVal);
    body.appendChild(row('ขนาดตัวอักษร', '10–24 px (เทอร์มินัลเป็นภาษาอังกฤษเสมอ ไม่เปลี่ยนตามภาษา UI)', tWrap));
    body.appendChild(switchRow('แถบคำสั่งลัด', 'quick-command chips', 'terminalChips'));
  }

  function buildRegistry(body) {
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
    body.appendChild(regBox);
  }

  function buildAbout(body) {
    const about = mk('div', 'about');
    const loading = mk('p', 'about-loading', 'กำลังโหลดข้อมูลเวอร์ชัน…');
    about.appendChild(loading);
    body.appendChild(about);
    api('/api/about').then((data) => {
      if (!about.isConnected) return;
      about.replaceChildren();
      renderAbout(about, data);
    }).catch((e) => {
      if (!about.isConnected) return;
      loading.className = 'about-error';
      loading.textContent = `โหลดข้อมูลเวอร์ชันไม่สำเร็จ: ${e.message}`;
    });
  }

  function renderAbout(about, data) {
    const startedTxt = new Date(data.startedAt).toLocaleString('th-TH');
    const uptimeTxt = fmtDuration(data.uptimeSec);
    const hero = mk('section', 'about-hero');
    const emblem = document.createElement('img');
    emblem.className = 'about-emblem'; emblem.src = '/favicon.svg'; emblem.alt = ''; emblem.width = 54; emblem.height = 54;
    const hm = mk('div', 'about-hero-main');
    const nr = mk('div', 'about-name-row');
    nr.append(mk('h3', 'about-name', data.osName || 'Muse OS'), mk('span', 'chip about-ver', `v${data.version}`));
    hm.append(nr, mk('p', 'about-tag', 'Muse Space เดสก์ท็อปส่วนตัวของเจ้าของเครื่อง — ทำงานในเบราว์เซอร์ ไม่ใช่ shell และไม่แตะ host'));
    const copyBtn = mk('button', 'btn about-copy');
    copyBtn.type = 'button';
    copyBtn.innerHTML = `${paneSvg('<rect x="9" y="9" width="10.5" height="11" rx="2"/><path d="M5.5 15V6.5a2 2 0 0 1 2-2h8"/>')}<span></span>`;
    copyBtn.querySelector('span').textContent = 'คัดลอกข้อมูลเวอร์ชัน';
    const summary = [
      `${data.osName} v${data.version} — build guide/spec ${data.guideVersion}`,
      `runtime: Node ${data.runtime.node} · ${data.runtime.platform}/${data.runtime.arch}`,
      `server started: ${startedTxt} · uptime ${uptimeTxt} (Muse OS server process)`,
      `limits: upload ≤ ${data.limits.maxUploadFileMiB} MiB/file · text edit ≤ ${data.limits.maxTextEditMiB} MiB · ZIP export ≤ ${data.limits.zipExportMaxMiB} MiB / ${data.limits.zipExportMaxEntries} entries`,
      `quota basis: ${data.quotaBasis}`,
      `licences: ${data.licences.map((x) => `${x.name} — ${x.licence}`).join('; ')}`,
    ].join('\n');
    copyBtn.addEventListener('click', async () => {
      const ok = await copyPlain(summary);
      if (ok) toast('คัดลอกข้อมูลเวอร์ชันแล้ว');
      else toast('คัดลอกไม่สำเร็จ — เบราว์เซอร์ไม่อนุญาตให้ใช้คลิปบอร์ด', { err: true });
    });
    hero.append(emblem, hm, copyBtn);
    about.appendChild(hero);

    const sec = (title) => { const s = mk('section', 'about-sec'); s.appendChild(mk('h3', null, title)); return s; };
    const kv = (rows) => {
      const dl = mk('dl', 'about-kv');
      for (const [k, v, mono] of rows) {
        dl.appendChild(mk('dt', null, k));
        dl.appendChild(mk('dd', mono ? 'about-mono' : null, v));
      }
      return dl;
    };

    const sVer = sec('เวอร์ชัน');
    sVer.appendChild(kv([
      ['OS', `${data.osName} · v${data.version}`],
      ['build guide/spec', data.guideVersion, true],
    ]));
    about.appendChild(sVer);

    const sRun = sec('รันไทม์');
    sRun.appendChild(kv([
      ['Node', data.runtime.node, true],
      ['platform/arch', `${data.runtime.platform} / ${data.runtime.arch}`, true],
      ['เริ่มทำงาน (server)', startedTxt],
      ['อัปไทม์ (server)', `${uptimeTxt} — process ของ Muse OS server ไม่ใช่ uptime ของ host`],
    ]));
    about.appendChild(sRun);

    const sLim = sec('ข้อจำกัด');
    sLim.appendChild(kv([
      ['อัปโหลด', `≤ ${data.limits.maxUploadFileMiB} MiB ต่อไฟล์`],
      ['แก้ข้อความ', `≤ ${data.limits.maxTextEditMiB} MiB`],
      ['ZIP export', `≤ ${data.limits.zipExportMaxMiB} MiB · ≤ ${Number(data.limits.zipExportMaxEntries).toLocaleString('en-US')} entries`],
      ['quota basis', data.quotaBasis, true],
    ]));
    about.appendChild(sLim);

    const sNew = sec('มีอะไรใหม่');
    for (const entry of (data.changelog || [])) {
      const log = mk('div', 'about-log');
      log.appendChild(mk('div', 'about-log-ver', entry.version));
      const ul = mk('ul', 'about-list');
      for (const it of (entry.items || [])) ul.appendChild(mk('li', null, it));
      log.appendChild(ul);
      sNew.appendChild(log);
    }
    if (!data.changelog || !data.changelog.length) sNew.appendChild(mk('p', 'muted set-note', 'ไม่มีข้อมูล changelog ในรันไทม์นี้'));
    about.appendChild(sNew);

    const sLic = sec('เครดิต & สัญญาอนุญาต');
    const lics = mk('div', 'about-lics');
    for (const lic of (data.licences || [])) {
      const row = mk('div', 'about-lic');
      row.append(mk('span', 'about-lic-name', lic.name), mk('span', 'about-lic-val', lic.licence));
      lics.appendChild(row);
    }
    sLic.appendChild(lics);
    sLic.appendChild(mk('p', 'muted set-note', 'ฟอนต์และไลบรารีถูก bundle ไว้ในเครื่อง (ไม่มี CDN) — ข้อความสัญญาอนุญาตเป็น plain text'));
    about.appendChild(sLic);

    const sDis = sec('ข้อจำกัดที่เปิดเผย');
    const ul = mk('ul', 'about-list');
    for (const d of (data.disclosures || [])) ul.appendChild(mk('li', null, d));
    sDis.appendChild(ul);
    about.appendChild(sDis);
  }

  function buildAuditPane(body) {
    const hint = document.createElement('p'); hint.className = 'muted set-note set-audit-hint'; hint.textContent = AUDIT_HINT;
    const box = document.createElement('div'); box.className = 'set-audit';
    body.append(hint, box);
    fillAudit(box);
  }

  function buildPane(id) {
    if (id === 'appearance') buildAppearance(paneBody);
    else if (id === 'editor') buildEditor(paneBody);
    else if (id === 'terminal') buildTerminal(paneBody);
    else if (id === 'registry') buildRegistry(paneBody);
    else if (id === 'about') buildAbout(paneBody);
    else if (id === 'audit') buildAuditPane(paneBody);
  }

  // Carry keyboard focus across a pane re-render (pane body is the stable container).
  function focusPath(container, el) {
    const path = [];
    let n = el;
    while (n && n !== container) {
      const p = n.parentElement;
      if (!p) return null;
      path.unshift([...p.children].indexOf(n));
      n = p;
    }
    return n === container ? path : null;
  }

  function nodeAtPath(container, path) {
    let n = container;
    for (const i of path) { n = n.children[i]; if (!n) return null; }
    return n;
  }

  function refresh() {
    if (!activeId || activeId === 'system' || activeId === 'audit') return;
    const active = document.activeElement;
    const fpath = active && paneBody.contains(active) ? focusPath(paneBody, active) : null;
    paneBody.replaceChildren();
    buildPane(activeId);
    if (fpath) {
      const el = nodeAtPath(paneBody, fpath);
      if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
    }
  }

  let activeId = null;
  let systemPane = null;

  function showPane(id, { focusPane = false } = {}) {
    const pane = PANES.find((p) => p.id === id);
    if (!pane) return;
    if (id === activeId) {
      if (focusPane) detail.focus({ preventScroll: true });
      return;
    }
    if (activeId === 'system' && id !== 'system' && systemPane) systemPane.unmount();
    activeId = id;
    try { localStorage.setItem(PANE_KEY, id); } catch { /* ignore */ }
    for (const b of buttons) {
      if (b.dataset.pane === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    setRoving(id);
    paneTitle.textContent = pane.label;
    paneBody.replaceChildren();
    paneBody.scrollTop = 0;
    if (id === 'system') {
      systemPane.mount(paneBody, win);
      systemPane.setActive(true);
    } else {
      buildPane(id);
    }
    if (focusPane) detail.focus({ preventScroll: true });
  }

  const win = openWindow({ appId: 'settings', title: 'ตั้งค่า', width: 940, height: 640, minWidth: 560, minHeight: 380, singleton: true, content: root });
  systemPane = createSystemPane();

  const stored = (() => { try { return localStorage.getItem(PANE_KEY); } catch { return null; } })();
  const initialId = PANES.some((p) => p.id === opts.pane) ? opts.pane
    : PANES.some((p) => p.id === stored) ? stored
    : PANES[0].id;

  activeCtrl = { win, showPane };
  window.__refreshSettings = () => { if (activeCtrl && activeCtrl.win === win) refresh(); };
  win.onClose = () => {
    if (systemPane) systemPane.destroy();
    systemPane = null;
    if (activeCtrl && activeCtrl.win === win) {
      activeCtrl = null;
      if (window.__refreshSettings) window.__refreshSettings = null;
    }
  };

  showPane(initialId, { focusPane: false });
  const initialBtn = buttons.find((b) => b.dataset.pane === initialId);
  if (initialBtn) initialBtn.focus({ preventScroll: true });
  return win;
}

// ---------- Audit log viewer ----------
let auditLimit = 50;
function ftime(iso) {
  try { return new Date(iso).toLocaleString('th-TH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
}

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
