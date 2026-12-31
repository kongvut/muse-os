// Editor app: Monaco (locally bundled in /vendor/editor/, lazy-loaded) + monaco-vim.
// One window with tabs, conflict-safe saving (server version check), draft recovery,
// load-order-safe model attachment, and in-editor error reporting (never a silent blank page).
import { api, ApiError, rawUrl, enc } from './api.js';
import { openWindow } from './wm.js';
import { dialog, promptDialog, toast } from './ui.js';
import { openPreview } from './preview.js';
import { kindOf } from './icons.js';

const LANG_BY_EXT = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  json: 'json', md: 'markdown', markdown: 'markdown', css: 'css', html: 'html', htm: 'html', xml: 'xml', svg: 'xml',
  py: 'python', go: 'go', rs: 'rust', java: 'java', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', sql: 'sql',
  sh: 'shell', bash: 'shell', zsh: 'shell', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', conf: 'ini', cfg: 'ini',
  txt: 'plaintext', log: 'plaintext', csv: 'plaintext', tsv: 'plaintext',
};
const EDITABLE_EXT = new Set(Object.keys(LANG_BY_EXT));

export function isEditableName(name) {
  const lower = String(name).toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : '';
  if (!ext) return true; // extensionless files open as plain text
  return EDITABLE_EXT.has(ext) || kindOf(lower) === 'text';
}

const settingsOf = () => (window.__museCtx && window.__museCtx.settings) || {};
const maxEditBytes = () => {
  const mib = window.__museCtx && window.__museCtx.limits && window.__museCtx.limits.maxTextEditMiB;
  return (Number(mib) || 2) * 1024 * 1024;
};
const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);
const parentDir = (p) => { const i = p.lastIndexOf('/'); return i <= 3 ? 'v:/' : p.slice(0, i); };

// ---------------- module state ----------------
let win = null;
let tabsEl; let bannerEl; let surfaceEl; let vimEl; let posEl; let infoEl; let errEl; let emptyEl;
let editor = null;
let monaco = null; let vimMod = null;
let vimAdapter = null; let exRegistered = false;
let tabs = []; // { id, path, name, model, viewState, version, dirty, readOnly, status, error, draftRestored }
let activeTab = null;
let tabSeq = 0;
let vendorPromise = null;
let textareaObserver = null;

// ---------------- vendor loading (lazy) ----------------
function loadVendor() {
  if (!vendorPromise) {
    vendorPromise = (async () => {
      if (!document.querySelector('link[data-vendor="editor"]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = '/vendor/editor/muse-editor.css'; link.dataset.vendor = 'editor';
        document.head.appendChild(link);
      }
      const workers = {
        editorWorkerService: '/vendor/editor/editor.worker.js',
        css: '/vendor/editor/css.worker.js', scss: '/vendor/editor/css.worker.js', less: '/vendor/editor/css.worker.js',
        html: '/vendor/editor/html.worker.js', handlebars: '/vendor/editor/html.worker.js', razor: '/vendor/editor/html.worker.js',
        json: '/vendor/editor/json.worker.js',
        typescript: '/vendor/editor/ts.worker.js', javascript: '/vendor/editor/ts.worker.js',
      };
      window.MonacoEnvironment = {
        // Monaco 0.58's default factory wraps workers in a blob: URL, which the CSP
        // (script-src 'self') blocks; hand it the same-origin module worker directly.
        getWorker(moduleId, label) {
          return new Worker(workers[label] || workers.editorWorkerService, { type: 'module', name: label });
        },
      };
      const mod = await import('/vendor/editor/muse-editor.js');
      monaco = mod.monaco; vimMod = mod;
      defineThemes();
      return mod;
    })();
  }
  return vendorPromise;
}

// ---------------- themes follow the OS palette ----------------
function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
function osThemeName() { return document.documentElement.dataset.theme === 'dark' ? 'muse-dark' : 'muse-light'; }

// Every token / chrome colour below is >= 4.5:1 on its editor background
// (measured ratios are recorded in docs/CONFORMANCE.md).
const EDITOR_PALETTES = {
  'muse-light': {
    dark: false, bg: '#FBF7EF', fg: '#2B2620',
    tok: {
      comment: '#6E6252', keyword: '#0B57D0', string: '#2F7D4E', number: '#A8561B', type: '#1C6E8C',
      fn: '#6D3FA6', tag: '#B23A48', attr: '#8A5A00', re: '#B0561A', op: '#5B4A3A', delim: '#5B4A3A', invalid: '#C42B1C',
    },
    lineNumber: '#7A6D5A', whitespace: '#D9CEBC',
    selection: '#BFD7FF', inactiveSelection: '#DCE5F2', selectionHighlight: '#CFE0FF', selectionHighlightBorder: '#006BFF55',
    wordHighlight: '#FFD9A866', wordHighlightStrong: '#FFC98A88',
    lineHighlight: '#F3ECDC', lineHighlightBorder: '#00000000',
    findMatch: '#FFE08A', findMatchBorder: '#C98A00', findMatchHighlight: '#FFE7B366', findMatchHighlightBorder: '#C98A0066',
    indent: '#E6DCC8', indentActive: '#C9B89D',
    bracketMatchBg: '#DCE9FF88', bracketMatchBorder: '#006BFF',
    bracket: ['#0B57D0', '#A8561B', '#6D3FA6', '#1C6E8C', '#8A5A00', '#B23A48'],
    widgetBg: '#FFFBF3', widgetFg: '#2B2620', widgetBorder: '#D8CBB4', widgetShadow: '#5A432133', widgetStatusBg: '#F0E7D7',
    suggestSelectedBg: '#E5EEFF', suggestSelectedFg: '#2B2620', suggestHighlight: '#0B57D0', suggestMatchBg: '#CFE0FF',
    overviewFind: '#C98A00', error: '#B3261E', warning: '#B7791F', info: '#006BFF', overviewSelection: '#006BFF80',
    scrollBg: '#B7A78F55', scrollHover: '#A08D7280', scrollActive: '#8A775CA0',
    diffInsText: '#2F7D4E33', diffDelText: '#B23A4833', diffInsLine: '#2F7D4E14', diffDelLine: '#B23A4814',
    diffInsOverview: '#2F7D4E', diffDelOverview: '#B23A48',
    inputBg: '#FFFFFF', inputBorder: '#D8CBB4', listHover: '#F3ECDC', listActive: '#E5EEFF', muted: '#695E4E',
  },
  'muse-dark': {
    dark: true, bg: '#2A231C', fg: '#F2E8DA',
    tok: {
      comment: '#A89884', keyword: '#F2A7C9', string: '#A8DBAE', number: '#FFC88A', type: '#8FE0E0',
      fn: '#C5B2FF', tag: '#FF9B8A', attr: '#FFD28A', re: '#FFB47A', op: '#D8C8B4', delim: '#C9B8A4', invalid: '#FF8F80',
    },
    lineNumber: '#9C8C78', whitespace: '#3F3428',
    selection: '#3F5E86', inactiveSelection: '#2F3F55', selectionHighlight: '#8EC5FF33', selectionHighlightBorder: '#8EC5FF88',
    wordHighlight: '#8EC5FF22', wordHighlightStrong: '#8EC5FF33',
    lineHighlight: '#33291F', lineHighlightBorder: '#00000000',
    findMatch: '#6B5A2A', findMatchBorder: '#FFD28A', findMatchHighlight: '#FFD28A40', findMatchHighlightBorder: '#FFD28A70',
    indent: '#3B3025', indentActive: '#5E4C3A',
    bracketMatchBg: '#33415F', bracketMatchBorder: '#8EC5FF',
    bracket: ['#8EC5FF', '#FFB47A', '#D8B4FF', '#93E3E0', '#FFD28A', '#FF9B8A'],
    widgetBg: '#33291F', widgetFg: '#F2E8DA', widgetBorder: '#4D3F2F', widgetShadow: '#00000066', widgetStatusBg: '#3D3125',
    suggestSelectedBg: '#3B4A63', suggestSelectedFg: '#F2E8DA', suggestHighlight: '#8EC5FF', suggestMatchBg: '#3A4B66',
    overviewFind: '#FFD28A', error: '#FF9B8A', warning: '#FFD28A', info: '#8EC5FF', overviewSelection: '#8EC5FF80',
    scrollBg: '#B7A78F33', scrollHover: '#B7A78F59', scrollActive: '#B7A78F80',
    diffInsText: '#A8DBAE2E', diffDelText: '#FF9B8A2E', diffInsLine: '#A8DBAE14', diffDelLine: '#FF9B8A14',
    diffInsOverview: '#A8DBAE', diffDelOverview: '#FF9B8A',
    inputBg: '#2A231C', inputBorder: '#4D3F2F', listHover: '#3A2F24', listActive: '#3B4A63', muted: '#B7A78F',
  },
};

let themesDefined = false;
function defineThemes() {
  if (themesDefined || !monaco) return;
  themesDefined = true;
  const accent = cssVar('--accent', '#006BFF');
  const strip = (c) => c.replace('#', '');
  for (const [name, p] of Object.entries(EDITOR_PALETTES)) {
    const t = p.tok;
    const rule = (token, color, fontStyle) => ({ token, foreground: strip(color), ...(fontStyle ? { fontStyle } : {}) });
    monaco.editor.defineTheme(name, {
      base: p.dark ? 'vs-dark' : 'vs',
      inherit: true,
      rules: [
        rule('comment', t.comment, 'italic'), rule('comment.doc', t.comment, 'italic'),
        rule('keyword', t.keyword), rule('keyword.control', t.keyword),
        rule('string', t.string), rule('string.escape', t.string),
        rule('number', t.number), rule('number.hex', t.number), rule('number.float', t.number),
        rule('type', t.type), rule('type.identifier', t.type),
        rule('function', t.fn), rule('entity.name.function', t.fn),
        rule('tag', t.tag), rule('metatag', t.tag),
        rule('attribute.name', t.attr), rule('attribute.name.html', t.attr),
        rule('attribute.value', t.string), rule('attribute.value.html', t.string),
        rule('regexp', t.re),
        rule('operator', t.op),
        rule('delimiter', t.delim), rule('delimiter.bracket', t.delim), rule('delimiter.parenthesis', t.delim),
        rule('delimiter.curly', t.delim), rule('delimiter.square', t.delim),
        rule('delimiter.html', t.delim), rule('delimiter.xml', t.delim),
        rule('invalid', t.invalid, 'underline'),
      ],
      colors: {
        'editor.background': p.bg,
        'editor.foreground': p.fg,
        'editorCursor.foreground': accent,
        'editorLineNumber.foreground': p.lineNumber,
        'editorLineNumber.activeForeground': p.fg,
        'editorGutter.background': p.bg,
        'editorWhitespace.foreground': p.whitespace,
        'editor.selectionBackground': p.selection,
        'editor.inactiveSelectionBackground': p.inactiveSelection,
        'editor.selectionHighlightBackground': p.selectionHighlight,
        'editor.selectionHighlightBorder': p.selectionHighlightBorder,
        'editor.wordHighlightBackground': p.wordHighlight,
        'editor.wordHighlightStrongBackground': p.wordHighlightStrong,
        'editor.lineHighlightBackground': p.lineHighlight,
        'editor.lineHighlightBorder': p.lineHighlightBorder,
        'editor.findMatchBackground': p.findMatch,
        'editor.findMatchBorder': p.findMatchBorder,
        'editor.findMatchHighlightBackground': p.findMatchHighlight,
        'editor.findMatchHighlightBorder': p.findMatchHighlightBorder,
        'editorIndentGuide.background1': p.indent,
        'editorIndentGuide.activeBackground1': p.indentActive,
        'editorBracketMatch.background': p.bracketMatchBg,
        'editorBracketMatch.border': p.bracketMatchBorder,
        'editorBracketHighlight.foreground1': p.bracket[0],
        'editorBracketHighlight.foreground2': p.bracket[1],
        'editorBracketHighlight.foreground3': p.bracket[2],
        'editorBracketHighlight.foreground4': p.bracket[3],
        'editorBracketHighlight.foreground5': p.bracket[4],
        'editorBracketHighlight.foreground6': p.bracket[5],
        'editorBracketHighlight.unexpectedBracket.foreground': t.invalid,
        'editorWidget.background': p.widgetBg,
        'editorWidget.foreground': p.widgetFg,
        'editorWidget.border': p.widgetBorder,
        'editorWidget.shadow': p.widgetShadow,
        'editorHoverWidget.background': p.widgetBg,
        'editorHoverWidget.foreground': p.widgetFg,
        'editorHoverWidget.border': p.widgetBorder,
        'editorHoverWidget.statusBarBackground': p.widgetStatusBg,
        'editorSuggestWidget.background': p.widgetBg,
        'editorSuggestWidget.border': p.widgetBorder,
        'editorSuggestWidget.foreground': p.widgetFg,
        'editorSuggestWidget.selectedBackground': p.suggestSelectedBg,
        'editorSuggestWidget.selectedForeground': p.suggestSelectedFg,
        'editorSuggestWidget.highlightForeground': p.suggestHighlight,
        'editorSuggestWidget.highlightMatchBackground': p.suggestMatchBg,
        'editorSuggestWidgetStatus.foreground': p.muted,
        'editorOverviewRuler.border': '#00000000',
        'editorOverviewRuler.findMatchForeground': p.overviewFind,
        'editorOverviewRuler.errorForeground': p.error,
        'editorOverviewRuler.warningForeground': p.warning,
        'editorOverviewRuler.infoForeground': p.info,
        'editorOverviewRuler.selectionHighlightForeground': p.overviewSelection,
        'editorError.foreground': p.error,
        'editorWarning.foreground': p.warning,
        'editorInfo.foreground': p.info,
        'scrollbarSlider.background': p.scrollBg,
        'scrollbarSlider.hoverBackground': p.scrollHover,
        'scrollbarSlider.activeBackground': p.scrollActive,
        'minimapSlider.background': p.scrollBg,
        'minimapSlider.hoverBackground': p.scrollHover,
        'minimapSlider.activeBackground': p.scrollActive,
        'diffEditor.border': p.widgetBorder,
        'diffEditor.insertedTextBackground': p.diffInsText,
        'diffEditor.removedTextBackground': p.diffDelText,
        'diffEditor.insertedLineBackground': p.diffInsLine,
        'diffEditor.removedLineBackground': p.diffDelLine,
        'diffEditorOverview.insertedForeground': p.diffInsOverview,
        'diffEditorOverview.removedForeground': p.diffDelOverview,
        'input.background': p.inputBg,
        'input.foreground': p.fg,
        'input.border': p.inputBorder,
        'inputOption.activeBorder': accent,
        'focusBorder': accent,
        'list.hoverBackground': p.listHover,
        'list.activeSelectionBackground': p.listActive,
        'list.activeSelectionForeground': p.fg,
        'editorLink.activeForeground': accent,
      },
    });
  }
}
function applyThemeToEditor() {
  if (!monaco || !editor) return;
  defineThemes();
  monaco.editor.setTheme(osThemeName());
}

// ---------------- window & chrome ----------------
function ensureWindow(opts = {}) {
  if (win && win.el && document.body.contains(win.el)) return win;
  const root = document.createElement('div');
  root.className = 'ed';
  root.innerHTML = `
    <div class="ed-tabs" role="tablist" aria-label="Open files"></div>
    <div class="ed-banner hidden" role="status"></div>
    <div class="ed-surface">
      <div class="ed-empty"><div class="ed-empty-box"><strong>ยังไม่ได้เปิดไฟล์</strong><span>ดับเบิลคลิกไฟล์ข้อความในแอปไฟล์ (หรือพิมพ์ <code>edit &lt;file&gt;</code> ในเทอร์มินัล) เพื่อเปิดในแท็บใหม่</span></div></div>
      <div class="ed-err hidden"><div class="ed-err-box"></div></div>
    </div>
    <div class="ed-status" aria-live="polite">
      <span class="ed-info"></span>
      <span class="ed-pos"></span>
      <span class="ed-vim"></span>
    </div>`;
  tabsEl = root.querySelector('.ed-tabs');
  bannerEl = root.querySelector('.ed-banner');
  surfaceEl = root.querySelector('.ed-surface');
  errEl = root.querySelector('.ed-err');
  emptyEl = root.querySelector('.ed-empty');
  vimEl = root.querySelector('.ed-vim');
  posEl = root.querySelector('.ed-pos');
  infoEl = root.querySelector('.ed-info');

  win = openWindow({ appId: 'editor', title: 'เอดิเตอร์', width: opts.w || 880, height: opts.h || 580, minWidth: 320, minHeight: 240, singleton: true, content: root, x: opts.x, y: opts.y });
  win.beforeClose = () => confirmCloseWindow();
  win.getRestoreState = () => ({ tabs: tabs.filter((t) => t.status === 'done' && t.model).map((t) => t.path), active: activeTab ? activeTab.path : undefined });
  win.onClose = () => cleanupWindow();
  window.addEventListener('muse:settings', onSettingsChanged);
  applyChromeFont();
  return win;
}

function cleanupWindow() {
  window.removeEventListener('muse:settings', onSettingsChanged);
  for (const t of tabs) { try { t.model && t.model.dispose(); } catch { /* ignore */ } }
  tabs = []; activeTab = null;
  detachVim();
  try { editor && editor.dispose(); } catch { /* ignore */ }
  editor = null; exRegistered = false; themesDefined = false;
  win = null;
}

function applyChromeFont() {
  if (!win || !win.el) return;
  const scale = Number(settingsOf().fontSizeScale) || 1;
  win.el.style.setProperty('--ed-fs', `${Math.round(13 * scale * 10) / 10}px`);
}

function setBanner(text, kind = '', actions = []) {
  bannerEl.replaceChildren();
  if (!text) { bannerEl.classList.add('hidden'); return; }
  bannerEl.classList.remove('hidden');
  bannerEl.className = `ed-banner ${kind}`.trim();
  const span = document.createElement('span');
  span.textContent = text;
  bannerEl.appendChild(span);
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn ed-banner-btn'; b.textContent = a.label;
    b.addEventListener('click', a.onClick);
    bannerEl.appendChild(b);
  }
}

function showInitError(err) {
  if (!errEl) return;
  errEl.classList.remove('hidden');
  const box = errEl.querySelector('.ed-err-box');
  box.replaceChildren();
  const h = document.createElement('strong'); h.textContent = 'โหลดตัวแก้ไขไม่สำเร็จ';
  const p = document.createElement('p'); p.textContent = String((err && err.message) || err || 'unknown error');
  const hint = document.createElement('p'); hint.className = 'muted'; hint.textContent = 'ไฟล์ไม่ถูกแก้ไข — ปิดหน้าต่างแล้วลองใหม่ได้ ตัวแก้ไขโหลดจาก /vendor/editor/ บนเซิร์ฟเวอร์นี้เท่านั้น';
  box.append(h, p, hint);
}
function clearInitError() { if (errEl) errEl.classList.add('hidden'); }

// ---------------- vim ----------------
function registerExCommands() {
  if (exRegistered || !vimMod) return;
  const Vim = vimMod.VimMode && vimMod.VimMode.Vim;
  if (!Vim || typeof Vim.defineEx !== 'function') return;
  exRegistered = true;
  Vim.defineEx('write', 'w', () => { saveActive(); });
  Vim.defineEx('quit', 'q', () => { closeTab(activeTab); });
  Vim.defineEx('wq', 'wq', async () => { const ok = await saveActive(); if (ok && activeTab && !activeTab.dirty) closeTab(activeTab); });
  Vim.defineEx('qall', 'qa', () => { for (const t of [...tabs]) closeTab(t); });
  Vim.defineEx('!', '!', () => { refuseShell(); });
  Vim.defineEx('shell', 'sh', () => { refuseShell(); });
}
function refuseShell() {
  setBanner('ไม่รองรับ :!command — ตัวแก้ไขนี้ไม่เรียก shell (ไม่มีการรันคำสั่งใด ๆ จากไฟล์)', 'warn');
  setTimeout(() => { if (bannerEl && bannerEl.textContent.startsWith('ไม่รองรับ :!command')) setBanner(''); }, 4000);
}

let vimModeObserver = null;
function syncVimMode() {
  if (!vimEl) return;
  const label = (vimEl.textContent || '').toLowerCase();
  const mode = label.includes('insert') ? 'insert' : label.includes('visual') ? 'visual' : label.includes('replace') ? 'replace' : 'normal';
  if (vimEl.dataset.mode !== mode) vimEl.dataset.mode = mode;
}
function attachVim() {
  if (!vimMod || !editor || vimAdapter) return;
  registerExCommands();
  vimEl.classList.remove('hidden');
  try {
    vimAdapter = vimMod.initVimMode(editor, vimEl);
    syncVimMode();
    vimModeObserver = new MutationObserver(syncVimMode);
    vimModeObserver.observe(vimEl, { childList: true, characterData: true, subtree: true });
  } catch (e) { vimAdapter = null; setBanner(`เปิด Vim mode ไม่สำเร็จ: ${e.message}`, 'warn'); }
}
function detachVim() {
  if (vimModeObserver) { vimModeObserver.disconnect(); vimModeObserver = null; }
  if (vimAdapter) { try { vimAdapter.dispose(); } catch { /* ignore */ } vimAdapter = null; }
  if (vimEl) { vimEl.replaceChildren(); vimEl.classList.add('hidden'); delete vimEl.dataset.mode; }
}

// ---------------- editor instance ----------------
function ensureEditor() {
  if (editor) return editor;
  if (!monaco) throw new Error('editor vendor not loaded');
  const s = settingsOf();
  const scale = Number(s.fontSizeScale) || 1;
  editor = monaco.editor.create(surfaceEl, {
    automaticLayout: true,
    fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: Math.round(13 * scale),
    minimap: { enabled: !!s.editorMinimap },
    wordWrap: s.editorWordWrap === false ? 'off' : 'on',
    tabSize: Number(s.editorTabSize) || 2,
    scrollBeyondLastLine: false,
    smoothScrolling: false,
    padding: { top: 8 },
    ariaLabel: 'Text editor',
  });
  applyThemeToEditor();
  editor.onDidChangeCursorPosition((e) => {
    posEl.textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`;
  });
  if (s.editorVimMode !== false) attachVim();
  return editor;
}

function onSettingsChanged(ev) {
  const s = (ev && ev.detail) || settingsOf();
  if (!win || !win.el) return;
  applyChromeFont();
  applyThemeToEditor();
  if (editor) {
    const scale = Number(s.fontSizeScale) || 1;
    editor.updateOptions({
      fontSize: Math.round(13 * scale),
      minimap: { enabled: !!s.editorMinimap },
      wordWrap: s.editorWordWrap === false ? 'off' : 'on',
      tabSize: Number(s.editorTabSize) || 2,
    });
    if (s.editorVimMode === false) detachVim(); else attachVim();
  }
}

// ---------------- tabs ----------------
function updateWindowTitle() {
  if (!win) return;
  const t = activeTab;
  const title = t ? `เอดิเตอร์ — ${t.name}${t.dirty ? ' •' : ''}` : 'เอดิเตอร์';
  if (win.title !== title) win.setTitle(title);
}

function updateTabsUI() {
  tabsEl.replaceChildren();
  for (const t of tabs) {
    const b = document.createElement('div');
    b.className = 'ed-tab' + (t === activeTab ? ' active' : '') + (t.dirty ? ' dirty' : '') + (t.status === 'error' ? ' err' : '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', t === activeTab ? 'true' : 'false');
    b.tabIndex = 0;
    const name = document.createElement('span'); name.className = 'ed-tab-name'; name.textContent = t.name;
    name.title = t.path;
    const dot = document.createElement('span'); dot.className = 'ed-tab-dot'; dot.setAttribute('aria-hidden', 'true');
    b.append(name, dot);
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'ed-tab-x'; x.setAttribute('aria-label', `Close ${t.name}`); x.textContent = '×';
    x.addEventListener('click', (ev) => { ev.stopPropagation(); closeTab(t); });
    b.appendChild(x);
    b.addEventListener('click', () => setActive(t));
    b.addEventListener('auxclick', (ev) => { if (ev.button === 1) closeTab(t); });
    b.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setActive(t); }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); closeTab(t); }
    });
    tabsEl.appendChild(b);
  }
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'ed-tab-new'; add.textContent = '+'; add.title = 'เปิดไฟล์ในแท็บใหม่ (เปิดจากแอปไฟล์)';
  add.addEventListener('click', () => toast('เปิดไฟล์จากแอปไฟล์เพื่อเพิ่มแท็บ'));
  tabsEl.appendChild(add);
  updateWindowTitle();
}

function setActive(tab) {
  if (!tab) return;
  if (activeTab && activeTab !== tab && editor && activeTab.model) {
    activeTab.viewState = editor.saveViewState();
  }
  activeTab = tab;
  updateTabsUI();
  renderActive();
}

function renderActive() {
  const t = activeTab;
  if (!win) return;
  if (!t) {
    posEl.textContent = ''; infoEl.textContent = '';
    setBanner('');
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (editor) editor.setModel(null);
    return;
  }
  if (emptyEl) emptyEl.classList.add('hidden');
  if (t.status === 'error') {
    setBanner(`เปิด ${t.name} ไม่สำเร็จ: ${t.error}`, 'err');
    infoEl.textContent = t.path;
    return;
  }
  if (t.status === 'loading') {
    setBanner(`กำลังเปิด ${t.name}…`, '');
    infoEl.textContent = t.path;
    return;
  }
  if (t.readOnly) {
    setBanner(`อ่านอย่างเดียว — ${t.size > maxEditBytes() ? `ไฟล์ใหญ่กว่าขีดจำกัดแก้ไข (${Math.round(maxEditBytes() / 1048576)} MiB) เปิดดูใน Preview` : 'ไฟล์นี้เปิดอ่านอย่างเดียว'}` + (t.size > maxEditBytes() ? '' : ''), 'warn');
  } else if (t.draftRestored) {
    setBanner('กู้คืนฉบับร่าง (ยังไม่บันทึก — ยังไม่ได้บันทึกลงเซิร์ฟเวอร์)', 'warn');
  } else {
    setBanner('');
  }
  infoEl.textContent = `${t.path}${t.version ? ` · v${t.version}` : ''}${t.readOnly ? ' · read-only' : ''}`;
  if (!editor || !t.model) return;
  if (editor.getModel() !== t.model) editor.setModel(t.model);
  if (t.viewState) { try { editor.restoreViewState(t.viewState); } catch { /* ignore */ } }
  applyLanguageOptions(t);
}

function applyLanguageOptions(t) {
  if (!editor || !t.model) return;
  const model = t.model;
  const ts = Number(settingsOf().editorTabSize) || 2;
  model.updateOptions({ tabSize: ts, insertSpaces: true });
  model.updateOptions({ readOnly: !!t.readOnly });
}

// ---------------- opening files ----------------
export async function openEditorFile(vpath) {
  ensureWindow();
  win.restore(); win.focus();
  const existing = tabs.find((t) => t.path === vpath);
  if (existing) { setActive(existing); return win; }
  const tab = {
    id: ++tabSeq, path: vpath, name: baseName(vpath), model: null, viewState: null,
    version: null, savedContent: '', dirty: false, readOnly: false, size: 0, status: 'loading', error: '', draftRestored: false,
  };
  tabs.push(tab);
  setActive(tab);
  await loadTab(tab);
  return win;
}

async function loadTab(tab) {
  try {
    // Race-safe: model creation waits for BOTH the vendor and the file read; either may finish first.
    const [mod, stat] = await Promise.all([
      loadVendor(),
      api(`/api/fs/stat?path=${enc(tab.path)}`),
    ]);
    if (stat.type !== 'file') throw new Error('ไม่ใช่ไฟล์');
    tab.size = stat.size;
    tab.version = stat.version || 1;
    if (stat.size > maxEditBytes()) {
      tab.status = 'done'; tab.readOnly = true;
      // too big for the editor: open read-only in Preview with the reason stated
      closeTab(tab, { force: true });
      toast(`ไฟล์ ${stat.size.toLocaleString()} ไบต์ ใหญ่กว่าขีดจำกัดแก้ไข ${Math.round(maxEditBytes() / 1048576)} MiB — เปิดแบบอ่านอย่างเดียวใน Preview`, { err: true });
      openPreview(tab.path);
      return;
    }
    const res = await fetch(rawUrl(tab.path), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`อ่านไฟล์ไม่สำเร็จ (HTTP ${res.status})`);
    const content = await res.text();
    tab.savedContent = content;

    ensureEditor();
    const uri = monaco.Uri.parse('muse://' + tab.path.replace(/^v:\//, ''));
    let model = monaco.editor.getModel(uri);
    if (model) model.dispose();
    const ext = tab.name.toLowerCase().includes('.') ? tab.name.toLowerCase().split('.').pop() : '';
    model = monaco.editor.createModel(content, LANG_BY_EXT[ext] || 'plaintext', uri);
    tab.model = model;
    tab.status = 'done';
    model.onDidChangeContent(() => {
      if (tab.loadingValue) return;
      const nowDirty = model.getValue() !== tab.savedContent;
      if (nowDirty !== tab.dirty) { tab.dirty = nowDirty; updateTabsUI(); }
      queueDraftSave(tab);
    });
    // draft recovery (labelled as a draft, never presented as saved)
    const draft = readDraft(tab.path);
    if (draft && draft.content !== content && draft.baseVersion === tab.version) {
      const r = await dialog({
        title: 'พบฉบับร่างที่ยังไม่บันทึก',
        text: `มีฉบับร่างของ "${tab.name}" (${new Date(draft.ts).toLocaleString('th-TH')}) ต่างจากไฟล์บนเซิร์ฟเวอร์ ต้องการกู้คืนไหมคะ?`,
        buttons: [{ label: 'กู้คืนฉบับร่าง', value: 'restore', primary: true }, { label: 'ทิ้งฉบับร่าง', value: 'discard' }],
      });
      if (r && r.value === 'restore') {
        tab.loadingValue = true;
        model.setValue(draft.content);
        tab.loadingValue = false;
        tab.dirty = true;
        tab.draftRestored = true;
        updateTabsUI();
      } else { clearDraft(tab.path); }
    }
    if (activeTab === tab) renderActive();
    else updateTabsUI();
    if (win && win.el && win.el.classList.contains('focused') && editor && editor.getModel() === tab.model) {
      setTimeout(() => { if (editor && editor.getModel() === tab.model && win && win.el.classList.contains('focused')) editor.focus(); }, 30);
    }
  } catch (e) {
    tab.status = 'error';
    tab.error = e.message || String(e);
    updateTabsUI();
    if (activeTab === tab) renderActive();
    if (!monaco) showInitError(e);
  }
}

export function openEditorWindow(opts = {}) {
  ensureWindow(opts);
  win.restore(); win.focus();
  return win;
}

/** Restore editor tabs from saved layout (saved paths only — drafts stay labelled drafts). */
export async function restoreEditorWindow(opts = {}, tabsList = [], activePath) {
  ensureWindow(opts);
  win.restore(); win.focus();
  for (const p of tabsList) await openEditorFile(p);
  if (activePath) {
    const t = tabs.find((x) => x.path === activePath);
    if (t) setActive(t);
  }
  return win;
}

// ---------------- drafts ----------------
const draftTimers = new Map();
const draftKey = (path) => `muse-draft:${path}`;
function readDraft(path) {
  try { const raw = localStorage.getItem(draftKey(path)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function clearDraft(path) { try { localStorage.removeItem(draftKey(path)); } catch { /* ignore */ } }
function queueDraftSave(tab) {
  clearTimeout(draftTimers.get(tab.id));
  draftTimers.set(tab.id, setTimeout(() => {
    try {
      if (!tab.dirty) { clearDraft(tab.path); return; }
      localStorage.setItem(draftKey(tab.path), JSON.stringify({ content: tab.model.getValue(), baseVersion: tab.version, ts: Date.now() }));
    } catch { /* quota */ }
  }, 600));
}

// ---------------- saving ----------------
export async function saveActive() {
  return saveTab(activeTab);
}

async function saveTab(tab, { force = false, silent = false } = {}) {
  if (!tab || !tab.model || tab.readOnly) return false;
  if (!tab.dirty && !force && !silent) { /* still allow :w to force a versioned write */ }
  const content = tab.model.getValue();
  try {
    const res = await api('/api/fs/write', { method: 'POST', body: { path: tab.path, content, baseVersion: tab.version, force } });
    tab.version = res.version;
    tab.savedContent = content;
    tab.dirty = false;
    tab.size = res.size;
    tab.draftRestored = false;
    clearDraft(tab.path);
    updateTabsUI();
    if (activeTab === tab) renderActive();
    toast(`บันทึกแล้ว: ${tab.name} (v${res.version})`, { timeout: 2200 });
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      return resolveConflict(tab, e);
    }
    if (e instanceof ApiError && e.status === 413) {
      setBanner(e.message, 'err');
      return false;
    }
    toast(`บันทึกไม่สำเร็จ: ${e.message}`, { err: true });
    return false;
  }
}

async function resolveConflict(tab, err) {
  const cur = (err.data && err.data.currentVersion) || '?';
  const r = await dialog({
    title: 'ไฟล์ถูกแก้ไขที่อื่น',
    text: `"${tab.name}" บนเซิร์ฟเวอร์เป็นเวอร์ชัน v${cur} แต่แท็บนี้แก้จาก v${tab.version} — เลือกวิธีจัดการ:`,
    buttons: [
      { label: 'โหลดจากเซิร์ฟเวอร์ (ทิ้งการแก้ไข)', value: 'reload' },
      { label: 'บันทึกเป็นไฟล์สำเนา', value: 'copy' },
      { label: 'เขียนทับ', value: 'overwrite' },
      { label: 'ยกเลิก', value: null, primary: true },
    ],
  });
  if (!r || !r.value) return false;
  if (r.value === 'reload') {
    try {
      const res = await fetch(rawUrl(tab.path), { credentials: 'same-origin' });
      const content = await res.text();
      const st = await api(`/api/fs/stat?path=${enc(tab.path)}`);
      tab.loadingValue = true;
      tab.model.setValue(content);
      tab.loadingValue = false;
      tab.savedContent = content;
      tab.version = st.version || cur;
      tab.dirty = false;
      clearDraft(tab.path);
      updateTabsUI(); renderActive();
      toast(`โหลด ${tab.name} v${tab.version} จากเซิร์ฟเวอร์`, { timeout: 2200 });
      return true;
    } catch (e2) { toast(`โหลดไม่สำเร็จ: ${e2.message}`, { err: true }); return false; }
  }
  if (r.value === 'copy') {
    const dot = tab.name.lastIndexOf('.');
    const suggested = dot > 0 ? `${tab.name.slice(0, dot)} (copy)${tab.name.slice(dot)}` : `${tab.name} (copy)`;
    const newName = await promptDialog({ title: 'บันทึกเป็นสำเนา', text: `ชื่อไฟล์ใหม่ในโฟลเดอร์ ${parentDir(tab.path)}`, value: suggested, okLabel: 'บันทึกสำเนา' });
    if (!newName) return false;
    const newPath = `${parentDir(tab.path) === 'v:/' ? 'v:/' : parentDir(tab.path) + '/'}${newName}`;
    try {
      const res = await api('/api/fs/write', { method: 'POST', body: { path: newPath, content: tab.model.getValue(), create: true } });
      toast(`บันทึกสำเนาเป็น ${newName} (v${res.version})`, { timeout: 2600 });
      openEditorFile(res.path);
      return false;
    } catch (e3) { toast(`บันทึกสำเนาไม่สำเร็จ: ${e3.message}`, { err: true }); return false; }
  }
  if (r.value === 'overwrite') {
    return saveTab(tab, { force: true });
  }
  return false;
}

// ---------------- closing ----------------
async function confirmCloseWindow() {
  const dirty = tabs.filter((t) => t.dirty);
  if (!dirty.length) return true;
  const r = await dialog({
    title: 'มีไฟล์ที่ยังไม่บันทึก',
    text: `${dirty.map((t) => t.name).join(', ')} — บันทึกก่อนปิดหรือไม่?`,
    buttons: [
      { label: 'บันทึกทั้งหมด', value: 'save', primary: true },
      { label: 'ทิ้งการแก้ไข', value: 'discard' },
      { label: 'ยกเลิก', value: null },
    ],
  });
  if (!r || !r.value) return false;
  if (r.value === 'save') {
    for (const t of dirty) {
      const ok = await saveTab(t);
      if (!ok) return false; // conflict cancelled / failed → keep the window open
    }
    return true;
  }
  if (r.value === 'discard') {
    for (const t of dirty) clearDraft(t.path);
    return true;
  }
  return false;
}

async function closeTab(tab, { force = false } = {}) {
  if (!tab) return;
  if (!force && tab.dirty) {
    const r = await dialog({
      title: `ปิด "${tab.name}"?`,
      text: 'มีการแก้ไขที่ยังไม่บันทึก',
      buttons: [{ label: 'บันทึก', value: 'save', primary: true }, { label: 'ทิ้งการแก้ไข', value: 'discard' }, { label: 'ยกเลิก', value: null }],
    });
    if (!r || !r.value) return;
    if (r.value === 'save') { const ok = await saveTab(tab); if (!ok && tab.dirty) return; }
    if (r.value === 'discard') clearDraft(tab.path);
  }
  const i = tabs.indexOf(tab);
  if (i >= 0) tabs.splice(i, 1);
  try { tab.model && tab.model.dispose(); } catch { /* ignore */ }
  if (activeTab === tab) activeTab = tabs[Math.min(i, tabs.length - 1)] || null;
  updateTabsUI();
  if (activeTab) { setActive(activeTab); } else if (win) { renderActive(); }
  if (!tabs.length && win && !win.closed) { /* keep empty window; user closes it */ }
}

// Ctrl/Cmd+S on the window
window.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
    if (!win || !win.el || !document.body.contains(win.el)) return;
    if (!win.el.classList.contains('focused')) return;
    ev.preventDefault();
    saveActive();
  }
});

// Test/debug hook (read-only state, used by the acceptance harness)
window.__museEditorState = () => ({
  hasEditor: !!editor,
  model: editor && editor.getModel() ? { path: (editor.getModel().uri && editor.getModel().uri.toString()) || '', value: editor.getModel().getValue().slice(0, 500), lines: editor.getModel().getLineCount() } : null,
  layout: editor ? { w: editor.getLayoutInfo().width, h: editor.getLayoutInfo().height } : null,
  tabs: tabs.map((t) => ({ path: t.path, dirty: t.dirty, status: t.status, version: t.version, readOnly: t.readOnly })),
  vim: !!vimAdapter,
});
