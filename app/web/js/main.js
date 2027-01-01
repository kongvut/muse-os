// Muse OS shell: lock screen, desktop, icons, dock, launcher, clock, status summary.
import { api } from './api.js';
import { initWM, allWindows } from './wm.js';
import { openFilesWindow } from './files.js';
import { openSettingsWindow } from './settings.js';
import { openTerminalWindow } from './terminal.js';
import { openEditorWindow } from './editor.js';
import { openPreviewWindow } from './preview.js';
import { appArt } from './icons.js';
import { closeMenu, fmtBytes, openMenu, toast } from './ui.js';

const $ = (s) => document.querySelector(s);

// Static build/guide version shown on the lock screen; Settings → เกี่ยวกับ shows instance config.
const BUILD_VERSION = '1.0.0';

let ctx = null;
let shellReady = false;
let clockTimer = null; let statusTimer = null; let loggingOut = false;

// App registry: id, name, icon, singleton, default/minimum sizes, file types it opens.
export const APPS = [
  { id: 'files', name: 'ไฟล์', icon: 'files', singleton: false, width: 860, height: 560, minWidth: 320, minHeight: 240, opensFileTypes: ['folder'], open: () => openFilesWindow('v:/') },
  { id: 'terminal', name: 'เทอร์มินัล', icon: 'terminal', singleton: false, width: 720, height: 420, minWidth: 300, minHeight: 200, opensFileTypes: [], open: () => openTerminalWindow() },
  { id: 'editor', name: 'เอดิเตอร์', icon: 'editor', singleton: true, width: 880, height: 580, minWidth: 320, minHeight: 240, opensFileTypes: ['text', 'code'], open: () => openEditorWindow() },
  { id: 'preview', name: 'ดูตัวอย่าง', icon: 'preview', singleton: false, width: 720, height: 560, minWidth: 320, minHeight: 240, opensFileTypes: ['image', 'pdf'], open: () => openPreviewWindow() },
  { id: 'settings', name: 'ตั้งค่า', icon: 'settings', singleton: true, width: 940, height: 640, minWidth: 560, minHeight: 380, opensFileTypes: [], open: () => openSettingsWindow(ctx) },
];
const appById = (id) => APPS.find((a) => a.id === id);

function applyLockFooter() {
  const el = $('#lock-footer');
  if (el) el.textContent = `Muse OS — v${BUILD_VERSION}`;
}

async function boot() {
  applyLockFooter();
  try { const cached = localStorage.getItem('muse-theme'); if (cached === 'light' || cached === 'dark') document.documentElement.dataset.theme = cached; } catch { /* ignore */ }
  let owner = false;
  try { owner = (await api('/api/session')).owner; } catch { owner = false; }
  if (!owner) return showLock();
  await initShell();
}

function showLock() {
  applyLockFooter();
  $('#lock').classList.remove('hidden');
  $('#desktop').classList.add('hidden');
  const form = $('#lock-form');
  const input = $('#lock-pass');
  const errEl = $('#lock-error');
  errEl.textContent = '';
  if (!form._wired) {
    form._wired = true;
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      errEl.textContent = '';
      try {
        await api('/api/login', { method: 'POST', body: { passphrase: input.value } });
        input.value = '';
        $('#lock').classList.add('hidden');
        await initShell();
      } catch (e) {
        errEl.textContent = e.message === 'wrong passphrase' ? 'passphrase ไม่ถูกต้อง'
          : e.status === 429 ? 'พยายามหลายครั้งเกินไป — รอสักครู่แล้วลองใหม่'
          : e.status === 0 ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้'
          : (e.message || 'เข้าสู่ระบบไม่สำเร็จ');
      }
    });
  }
  setTimeout(() => input.focus(), 50);
}

// ---------- settings application ----------
function resolveTheme(s) {
  if (s.theme === 'auto') return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return s.theme;
}

function wallpaperUrl(w) {
  if (typeof w === 'string' && w.startsWith('custom:')) return `/api/wallpaper/file/${encodeURIComponent(w.slice(7))}`;
  return `/assets/wallpapers/${w}.svg`;
}

export { wallpaperUrl };

function applySettings(s) {
  const html = document.documentElement;
  const resolved = resolveTheme(s);
  // remember the resolved theme so the lock screen matches on the next visit
  try { localStorage.setItem('muse-theme', resolved); } catch { /* ignore */ }
  html.dataset.theme = resolved;
  html.style.setProperty('--accent', s.accentColor);
  html.style.setProperty('--fs', String(s.fontSizeScale));
  html.classList.toggle('no-anim', !s.windowAnimations);
  document.body.classList.toggle('dock-top', s.dockPosition === 'top');
  const wp = $('#wallpaper');
  if (wp) wp.style.backgroundImage = `url(${wallpaperUrl(s.wallpaper)})`;
  window.dispatchEvent(new CustomEvent('muse:settings', { detail: s }));
}

async function initShell() {
  const boot = await api('/api/bootstrap');
  ctx = {
    config: boot.config, settings: boot.settings, layout: boot.layout, wallpapers: boot.wallpapers, limits: boot.limits, customWallpapers: boot.customWallpapers || [], apps: APPS,
    updateSettings(patch) { return updateSettings(patch); },
    previewSettings(patch) { applySettings({ ...ctx.settings, ...patch }); },
  };
  window.__museCtx = ctx;
  if (!shellReady) {
    initWM($('#windows'));
    window.addEventListener('wm:change', () => { renderDock(); scheduleLayoutSave(); });
    window.addEventListener('muse:layout', scheduleLayoutSave);
    window.addEventListener('resize', () => {
      clearTimeout(iconResizeTimer);
      iconResizeTimer = setTimeout(() => {
        if (!ctx) return;
        // Only unsaved (default-positioned) icons move; saved layout.json positions are re-applied as-is.
        if (defaultRows() !== lastDefaultRows) renderIcons();
      }, 150);
    });
    initChrome();
    shellReady = true;
  }
  applySettings(ctx.settings);
  $('#lock').classList.add('hidden');
  $('#desktop').classList.remove('hidden');
  renderIcons();
  renderDock();
  renderLauncher();
  if (!window.__museRestored) { window.__museRestored = true; setTimeout(() => restoreWindows(boot.layout.windows), 200); }
}

async function updateSettings(patch) {
  try {
    const next = await api('/api/settings', { method: 'POST', body: patch });
    ctx.settings = next;
    applySettings(next);
    if (window.__refreshSettings) window.__refreshSettings();
  } catch (e) {
    toast(`บันทึกการตั้งค่าไม่สำเร็จ: ${e.message}`, { err: true });
    if (window.__refreshSettings) window.__refreshSettings();
  }
}

// ---------- desktop icons ----------
const ICON_STEP = 104;
const ICON_MIN_ROWS = 3;
const ICON_MAX_ROWS = 5;
let lastDefaultRows = null;
let iconResizeTimer = null;

function setIconPos(el, x, y) { el.style.left = `${x}px`; el.style.top = `${y}px`; el.dataset.x = String(x); el.dataset.y = String(y); }

function defaultRows() {
  const fit = Math.floor((window.innerHeight - 200) / ICON_STEP);
  return Math.max(ICON_MIN_ROWS, Math.min(ICON_MAX_ROWS, fit));
}

function defaultIconPos(i) {
  const rows = defaultRows();
  return { x: 22 + Math.floor(i / rows) * ICON_STEP, y: 70 + (i % rows) * ICON_STEP };
}

function renderIcons() {
  const host = $('#desk-icons');
  lastDefaultRows = defaultRows();
  host.replaceChildren();
  APPS.forEach((app, i) => {
    const pos = (ctx.layout.iconPositions && ctx.layout.iconPositions[app.id]) || defaultIconPos(i);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'desk-icon';
    el.setAttribute('role', 'listitem');
    el.dataset.app = app.id;
    el.innerHTML = `<span class="di-art">${appArt(app.id, 56)}</span><span class="di-label"></span>`;
    el.querySelector('.di-label').textContent = app.name;
    setIconPos(el, pos.x, pos.y);
    let moved = false, dragging = false, sx = 0, sy = 0, ox = 0, oy = 0, lpTimer = null;

    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      dragging = true; moved = false;
      sx = ev.clientX; sy = ev.clientY; ox = Number(el.dataset.x); oy = Number(el.dataset.y);
      el.setPointerCapture(ev.pointerId);
      if (ev.pointerType !== 'mouse') {
        lpTimer = setTimeout(() => {
          lpTimer = null;
          if (!moved) el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: sx, clientY: sy }));
        }, 550);
      }
    });
    el.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      const maxX = Math.max(0, window.innerWidth - 100);
      const maxY = Math.max(0, window.innerHeight - 120);
      setIconPos(el, Math.min(maxX, Math.max(0, ox + dx)), Math.min(maxY, Math.max(0, oy + dy)));
    });
    const end = async (ev) => {
      if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
      if (!dragging) return;
      dragging = false;
      if (moved) {
        // snap to 16px grid and persist server-side
        const gx = Math.round(Number(el.dataset.x) / 16) * 16;
        const gy = Math.round(Number(el.dataset.y) / 16) * 16;
        setIconPos(el, gx, gy);
        try {
          const next = await api('/api/layout', { method: 'POST', body: { iconPositions: { [app.id]: { x: gx, y: gy } } } });
          ctx.layout = next;
        } catch (e) { toast(`บันทึกตำแหน่งไม่สำเร็จ: ${e.message}`, { err: true }); }
      } else if (ev.type === 'pointerup') {
        app.open();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // keyboard activation (Enter/Space fire click with detail 0; pointer clicks are handled by pointerup above)
    el.addEventListener('click', (ev) => { if (ev.detail === 0) app.open(); });
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      openMenu([
        { label: 'เปิด', onClick: () => app.open() },
        { sep: true },
        { label: 'ตั้งค่า', onClick: () => appById('settings').open() },
        { label: 'รีเซ็ตตำแหน่งไอคอนทั้งหมด', onClick: async () => {
          try { ctx.layout = await api('/api/layout', { method: 'POST', body: { iconPositions: {} } }); renderIcons(); } catch (e) { toast(e.message, { err: true }); }
        } },
      ], ev.clientX, ev.clientY);
    });
    host.appendChild(el);
  });
}

// ---------- dock ----------
function renderDock() {
  if (!shellReady || !ctx) return;
  const dock = $('#dock');
  dock.replaceChildren();
  const running = allWindows();
  const ids = [...new Set([...(ctx.layout.pinnedApps || []), ...running.map((w) => w.appId)])];
  for (const id of ids) {
    const app = appById(id);
    if (!app) continue;
    const ws = running.filter((w) => w.appId === id);
    const anyFocused = ws.some((w) => w.el.classList.contains('focused'));
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dock-btn dock-app' + (ws.length ? ' running' : '') + (anyFocused ? ' focused' : '');
    b.setAttribute('aria-label', app.name);
    b.title = app.name;
    b.innerHTML = `<span class="di-art">${appArt(id, 38)}</span>`;
    b.addEventListener('click', () => {
      const winsList = allWindows().filter((w) => w.appId === id);
      if (!winsList.length) return app.open();
      const focusedVisible = winsList.find((w) => w.el.classList.contains('focused') && !w.minimized);
      if (focusedVisible) return focusedVisible.minimize();
      const minim = winsList.find((w) => w.minimized);
      const target = minim || winsList[winsList.length - 1];
      target.restore(); target.focus();
    });
    b.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const pinned = (ctx.layout.pinnedApps || []).includes(id);
      openMenu([
        { label: pinned ? 'ถอดจาก dock' : 'ปักไว้ที่ dock', onClick: async () => {
          const nextPinned = pinned ? (ctx.layout.pinnedApps || []).filter((x) => x !== id) : [...(ctx.layout.pinnedApps || []), id];
          try { ctx.layout = await api('/api/layout', { method: 'POST', body: { pinnedApps: nextPinned } }); renderDock(); } catch (e) { toast(e.message, { err: true }); }
        } },
        { label: 'ปิดหน้าต่างทั้งหมดของแอปนี้', disabled: !ws.length, onClick: () => {
          for (const w of allWindows().filter((x) => x.appId === id)) w.close();
        } },
      ], ev.clientX, ev.clientY);
    });
    dock.appendChild(b);
  }
}

// ---------- launcher ----------
function renderLauncher() {
  const grid = $('#launcher-grid');
  grid.replaceChildren();
  for (const app of APPS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lapp'; b.dataset.name = app.name.toLowerCase();
    b.innerHTML = `<span class="di-art">${appArt(app.id, 46)}</span><span class="lapp-name"></span>`;
    b.querySelector('.lapp-name').textContent = app.name;
    b.addEventListener('click', () => { closeLauncher(); app.open(); });
    grid.appendChild(b);
  }
}

function openLauncher() {
  $('#launcher').classList.remove('hidden');
  const s = $('#launcher-search');
  s.value = '';
  filterLauncher('');
  setTimeout(() => s.focus(), 30);
}
function closeLauncher() { $('#launcher').classList.add('hidden'); }
function filterLauncher(q) {
  const needle = q.trim().toLowerCase();
  for (const el of document.querySelectorAll('#launcher-grid .lapp')) {
    el.style.display = !needle || el.dataset.name.includes(needle) ? '' : 'none';
  }
}

// ---------- clock + status summary ----------
function tickClock() {
  const now = new Date();
  const locale = (ctx && ctx.config && ctx.config.locale) || 'th';
  const loc = locale === 'th' ? 'th-TH' : (locale || undefined);
  const t = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }).format(now);
  const d = new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short' }).format(now);
  const te = $('#ss-time'); const de = $('#ss-date');
  if (te) te.textContent = t;
  if (de) de.textContent = d;
}

function setFill(id, pct) {
  const el = $('#' + id);
  if (!el) return;
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  el.style.width = `${p}%`;
  el.classList.toggle('warn', p >= 70 && p < 90);
  el.classList.toggle('crit', p >= 90);
}

async function pollStatus() {
  if (!ctx || loggingOut) return;
  try {
    const s = await api('/api/status');
    const st = s.storage;
    const pct = st.quotaBytes ? (st.usedBytes / st.quotaBytes) * 100 : 0;
    const elStore = $('#ss-storage'); if (elStore) elStore.textContent = `พื้นที่ ${pct.toFixed(1)}%`;
    setFill('ss-storage-fill', pct);
    const elCpu = $('#ss-cpu');
    if (elCpu) {
      if (s.cpu.percent === null || s.cpu.percent === undefined) { elCpu.textContent = 'CPU —'; elCpu.parentElement.style.opacity = '.55'; }
      else { elCpu.textContent = `CPU ${Math.round(s.cpu.percent)}%`; setFill('ss-cpu-fill', s.cpu.percent); }
    }
    const elMem = $('#ss-mem');
    if (elMem) {
      const mp = s.mem.totalBytes ? (s.mem.usedBytes / s.mem.totalBytes) * 100 : null;
      if (mp === null) { elMem.textContent = 'RAM —'; elMem.parentElement.style.opacity = '.55'; }
      else { elMem.textContent = `RAM ${Math.round(mp)}%`; setFill('ss-mem-fill', mp); }
    }
    const tr = $('#ss-trash');
    if (tr) {
      const n = s.trash ? s.trash.files : 0;
      if (n > 0) { tr.classList.remove('hidden'); tr.textContent = `Trash ${n}`; }
      else tr.classList.add('hidden');
    }
  } catch { /* keep last values */ }
}

function initChrome() {
  $('#launcher-btn').addEventListener('click', () => ($('#launcher').classList.contains('hidden') ? openLauncher() : closeLauncher()));
  $('#launcher').addEventListener('click', (ev) => { if (ev.target === $('#launcher')) closeLauncher(); });
  $('#launcher-search').addEventListener('input', (ev) => filterLauncher(ev.target.value));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { closeLauncher(); closeMenu(); }
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (ctx) applySettings(ctx.settings); });
  const qFiles = $('#ss-open-files');
  if (qFiles) qFiles.addEventListener('click', () => appById('files')?.open());
  const qSys = $('#ss-open-system');
  if (qSys) qSys.addEventListener('click', () => openSettingsWindow(ctx, { pane: 'system' }));
  const trChip = $('#ss-trash');
  if (trChip) {
    const openTrash = async () => { const m = await import('./files.js'); m.openTrashWindow(); };
    trChip.addEventListener('click', openTrash);
    trChip.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openTrash(); } });
  }
  const lockBtn = $('#ss-lock');
  if (lockBtn) {
    lockBtn.addEventListener('click', async () => {
      loggingOut = true;
      clearInterval(clockTimer); clearInterval(statusTimer);
      try { await api('/api/logout', { method: 'POST' }); } catch { /* fall through to the lock screen */ }
      location.reload();
    });
  }
  clearInterval(clockTimer); clearInterval(statusTimer);
  clockTimer = setInterval(tickClock, 1000);
  tickClock();
  statusTimer = setInterval(pollStatus, 30000);
  pollStatus();
}

boot();

// ---------- layout restore (apps, locations, terminal sessions, editor tabs) ----------
const RESTORABLE = new Set(['files', 'terminal', 'editor']);
let layoutSaveTimer = null;

function scheduleLayoutSave() {
  if (!shellReady || !ctx || !window.__museRestored) return;
  clearTimeout(layoutSaveTimer);
  layoutSaveTimer = setTimeout(saveWindowStates, 900);
}

async function saveWindowStates() {
  if (!ctx) return;
  // Phones open every app full-screen; saving those sheets would overwrite the desktop layout.
  if (window.matchMedia('(max-width: 719px)').matches) return;
  try {
    const windowsState = [];
    for (const w of allWindows()) {
      if (!RESTORABLE.has(w.appId) || typeof w.getRestoreState !== 'function') continue;
      const r = w.getRect ? w.getRect() : {};
      windowsState.push({ appId: w.appId, x: r.x, y: r.y, w: r.w, h: r.h, state: w.getRestoreState() });
    }
    ctx.layout = await api('/api/layout', { method: 'POST', body: { windows: windowsState } });
  } catch { /* layout save is best-effort */ }
}

async function restoreWindows(list) {
  if (!Array.isArray(list) || !list.length) return;
  if (window.matchMedia('(max-width: 719px)').matches) return; // phones: no geometry restore
  for (const w of list) {
    const geom = { x: w.x, y: w.y, w: w.w, h: w.h };
    try {
      if (w.appId === 'files') {
        const m = await import('./files.js');
        m.openFilesWindow((w.state && w.state.path) || 'v:/', { ...geom, view: w.state && w.state.view, sort: w.state && w.state.sort, order: w.state && w.state.order });
      } else if (w.appId === 'terminal') {
        const sid = w.state && w.state.sessionId;
        if (!sid) continue;
        const sessions = (await api('/api/terminal/sessions')).sessions;
        const s = sessions.find((x) => x.id === sid);
        if (!s) continue;
        const m = await import('./terminal.js');
        m.openSessionWindow(s, geom);
      } else if (w.appId === 'editor') {
        const tabsList = (w.state && w.state.tabs) || [];
        if (!tabsList.length) continue;
        const m = await import('./editor.js');
        await m.restoreEditorWindow(geom, tabsList, w.state && w.state.active);
      }
    } catch { /* a failed restore never breaks the shell */ }
  }
  scheduleLayoutSave();
}
