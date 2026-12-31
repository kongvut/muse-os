// Window manager: drag, resize, minimize/maximize/restore, focus/stacking, close.
import { appArt, svgGlyph } from './icons.js';

let host = null;
const wins = [];
let zTop = 10;
let seq = 0;
let cascade = 0;

const isMobile = () => window.matchMedia('(max-width: 719px)').matches;

function emit() { window.dispatchEvent(new CustomEvent('wm:change')); }

export function initWM(hostEl) {
  host = hostEl;
  const mq = window.matchMedia('(max-width: 719px)');
  mq.addEventListener?.('change', () => {
    if (mq.matches) return;
    for (const w of wins) {
      if (!w.openedOnMobile) continue;
      w.openedOnMobile = false;
      const vw = window.innerWidth, vh = window.innerHeight;
      w.el.style.width = `${Math.min(w.width, vw - 24)}px`;
      w.el.style.height = `${Math.min(w.height, vh - 24)}px`;
      w.el.style.left = '24px';
      w.el.style.top = '24px';
    }
    emit();
  });
}

export function listWindows() { return wins.map((w) => ({ id: w.id, appId: w.appId, title: w.title, minimized: w.minimized, focused: w === focusedWin() })); }

export function allWindows() { return wins.slice(); }

function focusedWin() { return wins.find((w) => w.el.classList.contains('focused')) || null; }

export function findWindow(appId) { return wins.find((w) => w.appId === appId) || null; }

export function openWindow({ appId, title, width = 760, height = 500, minWidth = 300, minHeight = 220, singleton = true, content, x: optX, y: optY }) {
  if (singleton) {
    const ex = findWindow(appId);
    if (ex) { ex.restore(); ex.focus(); return ex; }
  }
  const win = {
    id: ++seq, appId, title, singleton, minimized: false, maximized: false, prevRect: null,
    width, height, minWidth, minHeight, el: null, bodyEl: null, titleEl: null, openedOnMobile: isMobile(),
  };
  const el = document.createElement('div');
  el.className = 'win';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', title);
  el.dataset.app = appId;
  const vw = window.innerWidth, vh = window.innerHeight;
  const mobile = isMobile();
  const w = mobile ? vw : Math.min(width, vw - 24);
  const h = mobile ? vh : Math.min(height, vh - 24);
  const off = (cascade % 8) * 26;
  cascade += 1;
  const wantX = Number.isFinite(optX) ? optX : 24 + off;
  const wantY = Number.isFinite(optY) ? optY : 24 + off;
  const x = mobile ? 0 : Math.min(Math.max(0, wantX), Math.max(0, vw - w));
  const y = mobile ? 0 : Math.min(Math.max(0, wantY), Math.max(0, vh - h - 60));
  el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;

  el.innerHTML = `
    <div class="win-titlebar">
      <span class="win-title"></span>
      <div class="win-btns">
        <button class="win-btn min" aria-label="ย่อหน้าต่าง" title="ย่อ">${svgGlyph.min}</button>
        <button class="win-btn max" aria-label="ขยาย/คืนขนาด" title="ขยาย/คืนขนาด">${svgGlyph.max}</button>
        <button class="win-btn close" aria-label="ปิดหน้าต่าง" title="ปิด">${svgGlyph.close}</button>
      </div>
    </div>
    <div class="win-body"></div>
    <div class="rh rh-n" data-dir="n"></div><div class="rh rh-s" data-dir="s"></div>
    <div class="rh rh-w" data-dir="w"></div><div class="rh rh-e" data-dir="e"></div>
    <div class="rh rh-nw" data-dir="nw"></div><div class="rh rh-ne" data-dir="ne"></div>
    <div class="rh rh-sw" data-dir="sw"></div><div class="rh rh-se" data-dir="se"></div>`;
  win.el = el;
  win.bodyEl = el.querySelector('.win-body');
  win.titleEl = el.querySelector('.win-title');
  win.titleEl.textContent = title;
  win.bodyEl.appendChild(content);

  const bar = el.querySelector('.win-titlebar');
  const btnMin = el.querySelector('.win-btn.min');
  const btnMax = el.querySelector('.win-btn.max');
  const btnClose = el.querySelector('.win-btn.close');

  win.focus = () => {
    for (const w2 of wins) w2.el.classList.remove('focused');
    el.classList.add('focused');
    zTop += 1;
    el.style.zIndex = String(zTop);
    if (host.lastElementChild !== el) host.appendChild(el);
    emit();
  };
  win.minimize = () => {
    win.minimized = true;
    el.classList.add('minimized');
    const next = wins.filter((w2) => w2 !== win && !w2.minimized).pop();
    if (next) next.focus(); else emit();
  };
  win.restore = () => {
    win.minimized = false;
    el.classList.remove('minimized');
    emit();
  };
  win.toggleMax = () => {
    if (isMobile()) return;
    if (!win.maximized) {
      win.prevRect = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height };
      el.classList.add('maximized');
      el.style.left = '0px'; el.style.top = '0px';
      el.style.width = '100%'; el.style.height = '100%';
      win.maximized = true;
    } else {
      el.classList.remove('maximized');
      if (win.prevRect) Object.assign(el.style, win.prevRect);
      win.maximized = false;
    }
    emit();
  };
  win.close = async () => {
    if (win._closing) return;
    if (win.beforeClose) {
      win._closing = true;
      let ok = true;
      try { ok = await win.beforeClose(); } catch { ok = true; }
      win._closing = false;
      if (ok === false) return;
    }
    if (win.closed) return;
    win.closed = true;
    const i = wins.indexOf(win);
    if (i >= 0) wins.splice(i, 1);
    el.remove();
    const next = wins.filter((w2) => !w2.minimized).pop();
    if (next) next.focus(); else emit();
    if (win.onClose) { try { win.onClose(); } catch { /* ignore */ } }
  };
  win.setTitle = (t) => { win.title = t; win.titleEl.textContent = t; el.setAttribute('aria-label', t); emit(); };
  win.getRect = () => ({ x: Math.round(parseFloat(el.style.left) || 0), y: Math.round(parseFloat(el.style.top) || 0), w: Math.round(parseFloat(el.style.width) || el.offsetWidth || w), h: Math.round(parseFloat(el.style.height) || el.offsetHeight || h) });
  win.setContent = (node) => { win.bodyEl.replaceChildren(node); };

  btnMin.addEventListener('click', (e) => { e.stopPropagation(); win.minimize(); });
  btnMax.addEventListener('click', (e) => { e.stopPropagation(); win.toggleMax(); });
  btnClose.addEventListener('click', (e) => { e.stopPropagation(); win.close(); });

  // drag by titlebar
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    if (isMobile() || win.maximized) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const r = el.getBoundingClientRect();
    const baseL = r.left, baseT = r.top;
    bar.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const vw2 = window.innerWidth, vh2 = window.innerHeight;
      const nx = Math.min(Math.max(0, baseL + ev.clientX - startX), Math.max(0, vw2 - 60));
      const ny = Math.min(Math.max(0, baseT + ev.clientY - startY), Math.max(0, vh2 - 40));
      el.style.left = `${nx}px`; el.style.top = `${ny}px`;
    };
    const onUp = () => { bar.removeEventListener('pointermove', onMove); bar.removeEventListener('pointerup', onUp); emit(); };
    bar.addEventListener('pointermove', onMove);
    bar.addEventListener('pointerup', onUp);
  });
  bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) win.toggleMax(); });

  // resize handles
  for (const rh of el.querySelectorAll('.rh')) {
    rh.addEventListener('pointerdown', (e) => {
      if (isMobile() || win.maximized) return;
      e.preventDefault(); e.stopPropagation();
      const dir = rh.dataset.dir;
      const sr = el.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY;
      rh.setPointerCapture(e.pointerId);
      const onMove = (ev) => {
        let dx = ev.clientX - sx, dy = ev.clientY - sy;
        let left = sr.left, top = sr.top, w2 = sr.width, h2 = sr.height;
        if (dir.includes('e')) w2 = Math.max(win.minWidth, sr.width + dx);
        if (dir.includes('s')) h2 = Math.max(win.minHeight, sr.height + dy);
        if (dir.includes('w')) {
          const nw = Math.max(win.minWidth, sr.width - dx);
          left = sr.right - nw; w2 = nw;
        }
        if (dir.includes('n')) {
          const nh = Math.max(win.minHeight, sr.height - dy);
          top = sr.bottom - nh; h2 = nh;
        }
        // clamp to viewport
        if (left < 0) { w2 += left; left = 0; }
        if (top < 0) { h2 += top; top = 0; }
        el.style.left = `${left}px`; el.style.top = `${top}px`;
        el.style.width = `${w2}px`; el.style.height = `${h2}px`;
      };
      const onUp = () => { rh.removeEventListener('pointermove', onMove); rh.removeEventListener('pointerup', onUp); emit(); };
      rh.addEventListener('pointermove', onMove);
      rh.addEventListener('pointerup', onUp);
    });
  }

  el.addEventListener('pointerdown', () => { if (focusedWin() !== win) win.focus(); }, true);

  wins.push(win);
  host.appendChild(el);
  win.focus();
  return win;
}
