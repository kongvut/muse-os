// Terminal app: English-only allowlisted interpreter. No shell. Sessions live server-side
// (independent cwd + capped history); the input is never disabled while a command runs so
// focus is never lost (a disabled input drops browser focus and refocus before re-enable is a no-op).
import { api } from './api.js';
import { openWindow } from './wm.js';
import { dialog, toast } from './ui.js';

const windows = new Map(); // sessionId -> entry
const CHIPS = ['help', 'ls -l', 'pwd', 'tree', 'df -h', 'quota', 'status', 'clear'];
const isMobile = () => window.matchMedia('(max-width: 719px)').matches;
const settingsOf = () => (window.__museCtx && window.__museCtx.settings) || {};

// Warm-cocoa terminal palette; every colour is >= 4.5:1 on #1E1813 (see docs/CONFORMANCE.md).
const ANSI = {
  30: '#9A8B7B', 31: '#FF9B8A', 32: '#A6DBAE', 33: '#FFD28A', 34: '#8EC5FF', 35: '#D8B4FF', 36: '#93E3E0', 37: '#F4EBDD',
  90: '#B9A994', 91: '#FFB3A5', 92: '#B9E6BF', 93: '#FFE2B0', 94: '#A8D2FF', 95: '#E7C8FF', 96: '#A8ECEA', 97: '#FFF8EE',
};

function promptParts(prompt) {
  const s = String(prompt || '');
  const at = s.indexOf('@');
  const colon = at > 0 ? s.indexOf(':', at + 1) : -1;
  if (!s.endsWith('$ ') || at <= 0 || colon < 0) return null;
  return { user: s.slice(0, at), host: s.slice(at + 1, colon), path: s.slice(colon + 1, -2) };
}

function renderPrompt(el, prompt) {
  el.className = 'term-prompt';
  el.replaceChildren();
  const seg = promptParts(prompt);
  if (!seg) { el.textContent = prompt || ''; return; }
  const add = (cls, text) => {
    const span = document.createElement('span');
    span.className = cls; span.textContent = text;
    el.appendChild(span);
  };
  add('tp-user', seg.user); add('tp-at', '@'); add('tp-host', seg.host);
  add('tp-colon', ':'); add('tp-path', seg.path); add('tp-dollar', '$'); add('tp-tail', ' ');
}

function ansiToFragment(text) {
  const frag = document.createDocumentFragment();
  const parts = text.split(/\x1b\[(\d+)m/);
  let color = null; let bold = false;
  const add = (chunk) => {
    if (!chunk) return;
    const span = document.createElement('span');
    span.textContent = chunk;
    if (color) span.style.color = color;
    if (bold) span.style.fontWeight = '600';
    frag.appendChild(span);
  };
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) { add(parts[i]); continue; }
    const code = Number(parts[i]);
    if (code === 0) { color = null; bold = false; }
    else if (code === 1) bold = true;
    else if (code === 22) bold = false;
    else if (code === 39) color = null;
    else if (ANSI[code]) color = ANSI[code];
  }
  return frag;
}

export async function openTerminalWindow() {
  let sessions;
  try { sessions = (await api('/api/terminal/sessions')).sessions; } catch (e) { toast(`เปิดเทอร์มินัลไม่สำเร็จ: ${e.message}`, { err: true }); return null; }
  if (!sessions.length) {
    try { sessions = [await api('/api/terminal/session', { method: 'POST' })]; } catch (e) { toast(`สร้างเซสชันไม่สำเร็จ: ${e.message}`, { err: true }); return null; }
  }
  return openSessionWindow(sessions[sessions.length - 1]);
}

export async function openNewTerminalSession() {
  try {
    const s = await api('/api/terminal/session', { method: 'POST' });
    return openSessionWindow(s);
  } catch (e) { toast(`สร้างเซสชันไม่สำเร็จ: ${e.message}`, { err: true }); return null; }
}

export function openSessionWindow(session, opts = {}) {
  const existing = windows.get(session.id);
  if (existing) { existing.win.restore(); existing.win.focus(); return existing.win; }

  const root = document.createElement('div');
  root.className = 'term';
  root.innerHTML = `
    <div class="term-scroll" tabindex="-1" aria-label="Terminal output">
      <div class="term-out" role="log" aria-live="polite"></div>
    </div>
    <div class="term-line">
      <span class="term-prompt"></span><input class="term-input" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="Terminal command input" />
    </div>
    <div class="term-chips" role="toolbar" aria-label="Quick commands"></div>
    <div class="term-keys" role="toolbar" aria-label="Terminal keys"></div>`;
  const scrollEl = root.querySelector('.term-scroll');
  const outEl = root.querySelector('.term-out');
  const promptEl = root.querySelector('.term-prompt');
  const input = root.querySelector('.term-input');
  const chipsEl = root.querySelector('.term-chips');
  const keysEl = root.querySelector('.term-keys');

  const st = {
    id: session.id, cwd: session.cwd, prompt: session.prompt || '', history: [...(session.history || [])],
    histIdx: null, queue: Promise.resolve(), closed: false,
  };

  const win = openWindow({ appId: 'terminal', title: `Terminal — ${session.id} · ${session.cwd}`, width: opts.w || 720, height: opts.h || 420, minWidth: 300, minHeight: 200, singleton: false, content: root, x: opts.x, y: opts.y });
  windows.set(st.id, { win, st });

  function scrollBottom() { scrollEl.scrollTop = scrollEl.scrollHeight; }
  function appendBlock(text, cls = '') {
    const pre = document.createElement('pre');
    pre.className = 'term-block' + (cls ? ' ' + cls : '');
    pre.appendChild(ansiToFragment(text));
    outEl.appendChild(pre);
    scrollBottom();
    return pre;
  }
  function echoLine(prompt, line) {
    const div = document.createElement('div');
    div.className = 'term-echo';
    const p = document.createElement('span'); renderPrompt(p, prompt);
    const c = document.createElement('span'); c.className = 'term-cmd'; c.textContent = line;
    div.append(p, c);
    outEl.appendChild(div);
    scrollBottom();
  }
  function setPrompt(p) { st.prompt = p; renderPrompt(promptEl, p); }
  function refocus() {
    if (st.closed) return;
    if (isMobile()) { /* on mobile do not force the keyboard up; focus only after the owner taps */ if (document.activeElement === input) input.focus(); return; }
    const sel = window.getSelection && window.getSelection().toString();
    if (sel && outEl.contains(window.getSelection().anchorNode)) return; // don't steal text selection
    input.focus();
  }

  function termCols() {
    try {
      const cs = getComputedStyle(scrollEl);
      const inner = scrollEl.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
      const c = document.createElement('canvas').getContext('2d');
      c.font = `${cs.fontSize} ${cs.fontFamily}`;
      const cw = c.measureText('MMMMMMMMMM').width / 10 || 8;
      return Math.max(20, Math.min(200, Math.floor(inner / cw) - 1));
    } catch { return 80; }
  }

  async function runLine(lineRaw) {
    const line = String(lineRaw ?? '');
    echoLine(st.prompt, line);
    st.queue = st.queue.then(async () => {
      try {
        const out = await api('/api/terminal/run', { method: 'POST', body: { id: st.id, line, cols: termCols() } });
        if (out.clear) outEl.replaceChildren();
        if (out.output) appendBlock(out.output, out.err ? 'err' : '');
        if (out.prompt) setPrompt(out.prompt);
        if (out.cwd) win.setTitle(`Terminal — ${st.id} · ${out.cwd}`);
        if (out.action) {
          // an action opens another window (Editor/Preview) — it takes focus; do not steal it back
          if (out.action.type === 'edit') {
            const { openEditorFile } = await import('./editor.js');
            openEditorFile(out.action.path);
          } else if (out.action.type === 'open') {
            const { openPreview } = await import('./preview.js');
            openPreview(out.action.path);
          }
          return;
        }
      } catch (e) {
        appendBlock(e.message || 'command failed', 'err');
      }
      // only refocus when this terminal is the focused window (never steal focus from other apps)
      if (win.el && win.el.classList.contains('focused')) refocus();
    });
    return st.queue;
  }

  async function complete() {
    const line = input.value;
    try {
      const res = await api('/api/terminal/complete', { method: 'POST', body: { id: st.id, line } });
      const cands = res.candidates || [];
      if (!cands.length) return;
      if (cands.length === 1) {
        let c = cands[0];
        if (res.kind === 'path') {
          const head = line.slice(0, line.length - res.basePart.length);
          input.value = head + c + (c.endsWith('/') ? '' : ' ');
        } else {
          input.value = c + ' ';
        }
      } else {
        appendBlock(cands.join('  '));
      }
    } catch { /* ignore completion errors */ }
    refocus();
  }

  function clearInput(showCaret = false) {
    if (showCaret) echoLine(st.prompt, input.value + '^C');
    input.value = '';
  }

  // ---- keyboard ----
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const v = input.value;
      input.value = '';
      runLine(v);
      return;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (st.histIdx === null) st.histIdx = st.history.length;
      if (st.histIdx > 0) { st.histIdx -= 1; input.value = st.history[st.histIdx] || ''; }
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (st.histIdx === null) return;
      if (st.histIdx < st.history.length - 1) { st.histIdx += 1; input.value = st.history[st.histIdx] || ''; }
      else { st.histIdx = null; input.value = ''; }
      return;
    }
    if (ev.key === 'Tab') { ev.preventDefault(); complete(); return; }
    if (ev.key === 'l' && ev.ctrlKey) { ev.preventDefault(); outEl.replaceChildren(); return; }
    if (ev.key === 'c' && ev.ctrlKey) { ev.preventDefault(); clearInput(true); return; }
    if (ev.key === 'u' && ev.ctrlKey) { ev.preventDefault(); input.value = ''; return; }
  });
  input.addEventListener('focus', () => { st.histIdx = null; });

  // clicking the terminal surface refocuses the prompt (unless selecting text)
  root.addEventListener('pointerup', () => {
    if (st.closed) return;
    if (window.getSelection && window.getSelection().toString()) return;
    if (document.activeElement !== input && !isMobile()) input.focus();
  });

  // ---- chips ----
  chipsEl.replaceChildren();
  for (const c of CHIPS) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'term-chip'; b.textContent = c;
    b.addEventListener('click', () => { runLine(c); });
    chipsEl.appendChild(b);
  }
  const addBtn = document.createElement('button');
  addBtn.type = 'button'; addBtn.className = 'term-chip term-chip-add'; addBtn.textContent = '+ session';
  addBtn.title = 'New terminal session (independent directory + history)';
  addBtn.addEventListener('click', () => openNewTerminalSession());
  chipsEl.appendChild(addBtn);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'term-chip term-chip-close'; closeBtn.textContent = '× session';
  closeBtn.title = 'Close this session (removes its command history)';
  closeBtn.addEventListener('click', async () => {
    if (st.history.length) {
      const r = await dialog({
        title: `Close session ${st.id}?`,
        text: 'Its command history will be removed. Workspace files are not affected.',
        buttons: [{ label: 'Close session', value: 'close' }, { label: 'Cancel', value: null, primary: true }],
      });
      if (!r || r.value !== 'close') return;
    }
    try { await api('/api/terminal/close', { method: 'POST', body: { id: st.id } }); }
    catch (e) { toast(`close session failed: ${e.message}`, { err: true }); return; }
    await win.close();
  });
  chipsEl.appendChild(closeBtn);

  // ---- mobile shortcut row ----
  keysEl.replaceChildren();
  const keyDefs = [
    ['Tab', () => complete()],
    ['Ctrl+C', () => clearInput(true)],
    ['↑', () => { if (st.histIdx === null) st.histIdx = st.history.length; if (st.histIdx > 0) { st.histIdx -= 1; input.value = st.history[st.histIdx] || ''; } }],
    ['↓', () => { if (st.histIdx !== null && st.histIdx < st.history.length - 1) { st.histIdx += 1; input.value = st.history[st.histIdx] || ''; } else { st.histIdx = null; input.value = ''; } }],
  ];
  for (const [label, fn] of keyDefs) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'term-key'; b.textContent = label;
    b.addEventListener('click', fn);
    keysEl.appendChild(b);
  }

  // ---- appearance from settings ----
  function applyAppearance() {
    const s = settingsOf();
    root.style.setProperty('--term-fs', `${Number(s.terminalFontSize) || 14}px`);
    chipsEl.style.display = s.terminalChips === false ? 'none' : '';
  }
  applyAppearance();
  const onSettings = () => applyAppearance();
  window.addEventListener('muse:settings', onSettings);

  // restore notice (history is kept server-side; outputs are not replayed)
  if (st.history.length) appendBlock(`[session ${st.id} restored — ${st.history.length} previous commands in history (↑/↓)]`, 'dim');

  // prompt from the server session (falls back to the shell prompt rule)
  if (session.prompt) setPrompt(session.prompt);
  else {
    const cfg = window.__museCtx && window.__museCtx.config;
    if (cfg) {
      const s = settingsOf();
      const host = (typeof s.terminalHost === 'string' && s.terminalHost) || String(cfg.assistantName || 'assistant').toLowerCase().replace(/\s+/g, '');
      setPrompt(`${cfg.terminalUsername}@${host}:${st.cwd}$ `);
    }
  }

  win.getRestoreState = () => ({ sessionId: st.id });
  win.onClose = () => {
    st.closed = true;
    window.removeEventListener('muse:settings', onSettings);
    windows.delete(st.id);
  };

  // desktop: focus the prompt when the window opens / gains focus; mobile: don't force the keyboard
  const origFocus = win.focus;
  win.focus = () => { origFocus(); if (!isMobile() && !st.closed) input.focus(); };
  win.focus();
  if (!isMobile()) setTimeout(() => { if (!st.closed) input.focus(); }, 30);

  return win;
}

/** Called when `edit <file>` / `open <file>` are routed from elsewhere (not used, kept for symmetry). */
export function focusTerminalInput(sessionId) {
  const entry = windows.get(sessionId);
  if (entry && !isMobile()) entry.win.el.querySelector('.term-input')?.focus();
}
