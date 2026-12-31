// Shared UI primitives: toast, menus, dialogs (custom controls in OS visual language).
export function toast(msg, { err = false, timeout = 3600, action = null } = {}) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  if (action && typeof action.onClick === 'function') {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-act'; b.textContent = action.label || 'เลิกทำ';
    b.addEventListener('click', () => { el.remove(); action.onClick(); });
    el.appendChild(b);
    if (timeout < 8000) timeout = 8000;
  }
  host.appendChild(el);
  setTimeout(() => el.remove(), timeout);
}

let menuEsc = null;
export function closeMenu() {
  if (menuEsc) { document.removeEventListener('keydown', menuEsc); menuEsc = null; }
  const layer = document.getElementById('menu-layer');
  if (!layer) return;
  layer.classList.add('hidden');
  layer.replaceChildren();
}

export function openMenu(items, x, y) {
  closeMenu();
  const layer = document.getElementById('menu-layer');
  layer.replaceChildren();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.setAttribute('role', 'menu');
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { const s = document.createElement('div'); s.className = 'ctx-sep'; menu.appendChild(s); continue; }
    if (it.head) { const h = document.createElement('div'); h.className = 'ctx-head'; h.textContent = it.head; menu.appendChild(h); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.textContent = it.label + (it.checked ? '  ✓' : '');
    b.disabled = !!it.disabled;
    b.addEventListener('click', () => { closeMenu(); it.onClick && it.onClick(); });
    menu.appendChild(b);
  }
  layer.appendChild(menu);
  const r = menu.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  menu.style.left = `${Math.max(4, Math.min(x, vw - r.width - 6))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, vh - r.height - 6))}px`;
  layer.classList.remove('hidden');
  layer.onclick = (e) => { if (e.target === layer) closeMenu(); };
  menuEsc = (ev) => { if (ev.key === 'Escape') closeMenu(); };
  document.addEventListener('keydown', menuEsc);
  return menu;
}

/** Generic dialog. opts: { title, text (string|Node), buttons: [{label, value, primary}], input: {placeholder, value, type}, checkbox: {label} }
 *  Resolves with { value, input?, checked? } or null when cancelled/ESC. */
export function dialog(opts) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const host = document.getElementById('modal-host');
    const back = document.createElement('div');
    back.className = 'dialog-backdrop';
    const box = document.createElement('div');
    box.className = 'dialog';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const h = document.createElement('h3'); h.textContent = opts.title || '';
    box.appendChild(h);
    if (opts.text) {
      if (typeof opts.text === 'string') { const p = document.createElement('p'); p.textContent = opts.text; box.appendChild(p); }
      else box.appendChild(opts.text);
    }
    let inputEl = null;
    if (opts.input) {
      inputEl = document.createElement('input');
      inputEl.className = 'input';
      inputEl.type = opts.input.type || 'text';
      inputEl.placeholder = opts.input.placeholder || '';
      inputEl.value = opts.input.value || '';
      inputEl.style.marginTop = '10px';
      box.appendChild(inputEl);
    }
    let checkEl = null;
    if (opts.checkbox) {
      const lab = document.createElement('label');
      lab.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:10px;font-size:.82rem;';
      checkEl = document.createElement('input');
      checkEl.type = 'checkbox';
      lab.appendChild(checkEl);
      lab.appendChild(document.createTextNode(opts.checkbox.label));
      box.appendChild(lab);
    }
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const buttons = opts.buttons || [{ label: 'ตกลง', value: 'ok', primary: true }, { label: 'ยกเลิก', value: null }];
    let settled = false;
    const finish = (val) => {
      if (settled) return; settled = true;
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      try { if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) prevFocus.focus(); } catch { /* ignore */ }
      resolve(val);
    };
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (b.primary ? ' btn-accent' : '');
      btn.textContent = b.label;
      btn.addEventListener('click', () => finish({ value: b.value, input: inputEl ? inputEl.value : undefined, checked: checkEl ? checkEl.checked : undefined }));
      actions.appendChild(btn);
    }
    box.appendChild(actions);
    back.appendChild(box);
    host.appendChild(back);
    const onKey = (ev) => {
      if (ev.key === 'Tab') {
        // focus trap: keep keyboard focus inside the dialog
        const focusables = [...box.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
        if (focusables.length) {
          const first = focusables[0]; const last = focusables[focusables.length - 1];
          if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
          else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
          else if (!box.contains(document.activeElement)) { ev.preventDefault(); first.focus(); }
        }
        return;
      }
      if (ev.key === 'Escape') { ev.stopPropagation(); finish(null); }
      if (ev.key === 'Enter' && inputEl && document.activeElement === inputEl) {
        ev.preventDefault();
        const prim = buttons.find((b) => b.primary) || buttons[0];
        finish({ value: prim ? prim.value : 'ok', input: inputEl.value, checked: checkEl ? checkEl.checked : undefined });
      }
    };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', (ev) => { if (ev.target === back) finish(null); });
    setTimeout(() => { (inputEl || box.querySelector('button.btn-accent') || box).focus?.(); if (inputEl) inputEl.select?.(); }, 0);
  });
}

export async function promptDialog({ title, text, value = '', placeholder = '', okLabel = 'ตกลง' }) {
  const r = await dialog({ title, text, input: { value, placeholder }, buttons: [{ label: okLabel, value: 'ok', primary: true }, { label: 'ยกเลิก', value: null }] });
  if (!r || r.value === null) return null;
  return r.input ?? '';
}

export function fmtBytes(n) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let v = Number(n) || 0, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toFixed(v < 10 ? 2 : 1)} ${units[i]}`;
}

export function fmtTime(iso) {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat('th-TH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
  } catch { return ''; }
}
