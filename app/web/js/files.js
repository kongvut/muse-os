// Files app: browse, grid/list, search, sort, rename, copy, move, create, upload, drop.
import { api, enc, rawUrl } from './api.js';
import { openWindow } from './wm.js';
import { fileIcon, kindOf, svgGlyph } from './icons.js';
import { closeMenu, dialog, fmtBytes, fmtTime, openMenu, promptDialog, toast } from './ui.js';
import { openPreview } from './preview.js';
import { openEditorFile, isEditableName } from './editor.js';

function baseName(p) { const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
function parentOf(p) { if (p === 'v:/') return null; const i = p.lastIndexOf('/'); return i <= 3 ? 'v:/' : p.slice(0, i); }
function joinPath(dir, name) { return dir === 'v:/' ? `v:/${name}` : `${dir}/${name}`; }

const RECENT = 'recent:/';
const TRASH_SENTINEL = 'trash:/';

// live Files windows so "open Trash" can reuse one instead of stacking a new window
const filesWindows = [];
export function openTrashWindow() {
  const last = filesWindows[filesWindows.length - 1];
  if (last && last.win && last.win.el && document.body.contains(last.win.el)) {
    last.win.restore(); last.win.focus(); last.go('trash:/');
    return last.win;
  }
  return openFilesWindow('trash:/');
}

export function openFilesWindow(initialPath = 'v:/', opts = {}) {
  const st = {
    path: initialPath, view: opts.view === 'list' ? 'list' : 'grid', sort: ['name', 'size', 'type', 'modified'].includes(opts.sort) ? opts.sort : 'name', order: opts.order === 'desc' ? 'desc' : 'asc', foldersFirst: true,
    q: '', recursive: false, entries: [], sel: new Set(), lastIdx: -1, clipboard: null,
    uploads: [], batchMode: null, busy: false,
  };

  const isRecentShim = () => st.path === RECENT;
  const root = document.createElement('div');
  root.className = 'files';
  root.innerHTML = `
    <div class="files-bar">
      <div class="files-nav" role="group" aria-label="นำทาง">
        <button type="button" class="btn btn-ghost btn-icon" data-act="back" title="ย้อนกลับ" aria-label="ย้อนกลับ">${svgGlyph.back}</button>
        <button type="button" class="btn btn-ghost btn-icon" data-act="up" title="ขึ้นหนึ่งระดับ" aria-label="ขึ้นหนึ่งระดับ">${svgGlyph.up}</button>
        <button type="button" class="btn btn-ghost btn-icon" data-act="recent" title="Recent — ไฟล์ล่าสุด" aria-label="Recent — ไฟล์ล่าสุด"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></button>
        <button type="button" class="btn btn-ghost btn-icon trash-btn" data-act="trash" title="Trash" aria-label="Trash"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg><span class="trash-badge hidden" data-el="trashbadge"></span></button>
        <button type="button" class="btn btn-ghost" data-act="emptytrash" aria-label="ล้าง Trash" hidden>ล้าง Trash</button>
      </div>
      <div class="crumbs" data-el="crumbs"></div>
      <div class="files-tools">
        <label class="searchbox-wrap">
          <span class="search-ico" aria-hidden="true">${svgGlyph.search}</span>
          <input class="input searchbox" data-el="search" type="search" placeholder="ค้นหา…" aria-label="ค้นหาไฟล์">
        </label>
        <div class="files-group" role="group" aria-label="การแสดงผล">
          <button type="button" class="btn btn-ghost btn-icon" data-act="sort" title="เรียงลำดับ" aria-label="เรียงลำดับ">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M6 12h12M9 17h6"/></svg>
          </button>
          <button type="button" class="btn btn-ghost btn-icon" data-act="view" title="สลับมุมมอง" aria-label="สลับมุมมอง">${svgGlyph.grid}</button>
        </div>
        <div class="files-group files-group-primary" role="group" aria-label="จัดการไฟล์">
          <button type="button" class="btn btn-ghost btn-icon" data-act="newfolder" title="โฟลเดอร์ใหม่" aria-label="โฟลเดอร์ใหม่">${svgGlyph.newfolder}</button>
          <button type="button" class="btn btn-ghost btn-icon" data-act="newfile" title="ไฟล์ใหม่" aria-label="ไฟล์ใหม่">${svgGlyph.newfile}</button>
          <button type="button" class="btn btn-ghost btn-icon" data-act="upload" title="อัปโหลดไฟล์" aria-label="อัปโหลดไฟล์">${svgGlyph.upload}</button>
        </div>
      </div>
      <input data-el="fileinput" type="file" multiple hidden>
    </div>
    <div class="files-sub" data-el="sub">
      <span class="files-scope" data-el="scope">Workspace</span>
      <span class="chip files-rec" data-el="recChip" role="button" tabindex="0" hidden>รวมโฟลเดอร์ย่อย: ปิด</span>
      <span class="files-selinfo" data-el="selinfo"></span>
    </div>
    <div class="files-body" data-el="body" tabindex="0" role="grid" aria-label="รายการไฟล์"></div>
    <div class="files-status">
      <span data-el="count"></span>
      <span data-el="quota"></span>
    </div>
    <div class="uploads hidden" data-el="uploads"></div>`;

  const $ = (sel) => root.querySelector(sel);
  const elCrumbs = $('[data-el=crumbs]');
  const elBody = $('[data-el=body]');
  const elSearch = $('[data-el=search]');
  const elCount = $('[data-el=count]');
  const elQuota = $('[data-el=quota]');
  const elSub = $('[data-el=sub]');
  const elSelInfo = $('[data-el=selinfo]');
  const elRecChip = $('[data-el=recChip]');
  const elUploads = $('[data-el=uploads]');
  const elFileInput = $('[data-el=fileinput]');
  const elViewBtn = $('[data-act=view]');

  const win = openWindow({ appId: 'files', title: 'ไฟล์', width: opts.w || 880, height: opts.h || 580, minWidth: 320, minHeight: 230, singleton: false, content: root, x: opts.x, y: opts.y });
  win.setTitle('ไฟล์ — v:/');
  const regEntry = { win, go: (p) => { if (p) { st.history.push(st.path); nav(p); } } };
  filesWindows.push(regEntry);
  const prevOnClose = null;
  win.onClose = () => { const i = filesWindows.indexOf(regEntry); if (i >= 0) filesWindows.splice(i, 1); };
  win.getRestoreState = () => ({ path: (isRecentShim() || st.path === TRASH_SENTINEL) ? 'v:/' : st.path, view: st.view, sort: st.sort, order: st.order });

  // navigation history (for the back button)
  st.history = [];

  function navTo(p) { if (st.path !== p) st.history.push(st.path); nav(p); }

  // ---------- helpers ----------
  function selectedEntries() { return st.entries.filter((e) => st.sel.has(e.path)); }

  function updateSelInfo() {
    const n = st.sel.size;
    elSelInfo.textContent = n ? `เลือก ${n} รายการ` : '';
  }

  function setTitle() {
    const name = st.path === 'v:/' ? 'v:' : baseName(st.path);
    win.setTitle(`ไฟล์ — ${name}`);
  }

  const isRecent = () => st.path === RECENT;
  const isTrash = () => st.path === TRASH_SENTINEL;
  const layoutChanged = () => { try { window.dispatchEvent(new CustomEvent('muse:layout')); } catch { /* ignore */ } };

  async function refresh(keepSel = false) {
    if (isTrash()) {
      try {
        const data = await api('/api/trash');
        let list = (data.items || []).map((x) => ({ name: x.name, path: TRASH_SENTINEL + x.id, type: x.type === 'folder' ? 'folder' : 'file', size: x.size || 0, modified: x.deletedAt, originalPath: x.originalPath, trashId: x.id }));
        const q = st.q.trim().toLowerCase();
        if (q) list = list.filter((e) => e.name.toLowerCase().includes(q) || String(e.originalPath || '').toLowerCase().includes(q));
        const dir = st.order === 'desc' ? -1 : 1;
        const cmp = { name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => a.size - b.size, type: (a, b) => a.name.localeCompare(b.name), modified: (a, b) => String(a.modified).localeCompare(String(b.modified)) }[st.sort] || ((a, b) => a.name.localeCompare(b.name));
        list.sort((a, b) => dir * cmp(a, b));
        st.entries = list;
        st.truncated = false;
        if (!keepSel) st.sel.clear();
        setTrashBadge(data.total, data.bytes);
        render();
        win.setTitle('ไฟล์ — Trash');
      } catch (e) { toast(`โหลด Trash ไม่สำเร็จ: ${e.message}`, { err: true }); }
      updateQuota();
      return;
    }
    if (isRecent()) {
      try {
        const data = await api('/api/recent?limit=100');
        let list = data.entries.map((x) => ({ ...x, type: 'file' }));
        const q = st.q.trim().toLowerCase();
        if (q) list = list.filter((e) => e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q));
        const dir = st.order === 'desc' ? -1 : 1;
        const cmp = { name: (a, b) => a.name.localeCompare(b.name), size: (a, b) => a.size - b.size, type: (a, b) => a.name.localeCompare(b.name), modified: (a, b) => String(a.modified).localeCompare(String(b.modified)) }[st.sort] || ((a, b) => a.name.localeCompare(b.name));
        list.sort((a, b) => dir * cmp(a, b));
        st.entries = list;
        st.truncated = false;
        if (!keepSel) st.sel.clear();
        render();
        win.setTitle('ไฟล์ — Recent');
      } catch (e) { toast(`โหลด Recent ไม่สำเร็จ: ${e.message}`, { err: true }); }
      updateQuota();
      return;
    }
    const params = new URLSearchParams({ path: st.path, sort: st.sort, order: st.order, foldersFirst: st.foldersFirst ? '1' : '0' });
    if (st.q.trim()) { params.set('q', st.q.trim()); if (st.recursive) params.set('recursive', '1'); }
    try {
      const data = await api(`/api/fs/list?${params.toString()}`);
      st.entries = data.entries;
      st.truncated = !!data.truncated;
      if (!keepSel) st.sel.clear();
      else st.sel = new Set([...st.sel].filter((p) => st.entries.some((e) => e.path === p)));
      render();
      setTitle();
    } catch (e) {
      toast(`โหลดรายการไม่สำเร็จ: ${e.message}`, { err: true });
    }
    updateQuota();
  }

  async function updateQuota() {
    try {
      const s = await api('/api/status');
      const { usedBytes, quotaBytes } = s.storage;
      const pct = quotaBytes ? Math.round((usedBytes / quotaBytes) * 1000) / 10 : 0;
      elQuota.textContent = `ใช้ ${fmtBytes(usedBytes)} / ${fmtBytes(quotaBytes)} (${pct}%)`;
      elQuota.style.color = pct >= 90 ? 'var(--danger)' : '';
      if (s.trash) setTrashBadge(s.trash.files || 0, s.trash.bytes || 0);
    } catch { elQuota.textContent = ''; }
  }

  function render() {
    // crumbs
    elCrumbs.replaceChildren();
    if (isTrash()) {
      const tb = document.createElement('button');
      tb.className = 'crumb cur'; tb.textContent = 'Trash (ถังขยะ)';
      elCrumbs.appendChild(tb);
    } else if (isRecent()) {
      const rb = document.createElement('button');
      rb.className = 'crumb cur'; rb.textContent = 'Recent (ล่าสุด)';
      elCrumbs.appendChild(rb);
    } else {
      const segs = st.path === 'v:/' ? [] : st.path.slice(3).split('/');
      const mk = (label, targetPath, cur) => {
        const b = document.createElement('button');
        b.className = 'crumb' + (cur ? ' cur' : '');
        b.textContent = label;
        b.addEventListener('click', () => navTo(targetPath));
        return b;
      };
      elCrumbs.appendChild(mk('v:', 'v:/', segs.length === 0));
      let acc = 'v:/';
      segs.forEach((s, i) => {
        acc = joinPath(acc, s);
        const sep = document.createElement('span'); sep.className = 'crumb-sep'; sep.textContent = '›';
        elCrumbs.appendChild(sep);
        elCrumbs.appendChild(mk(s, acc, i === segs.length - 1));
      });
    }

    // scope text
    const scopeEl = $('[data-el=scope]');
    if (st.q.trim()) scopeEl.textContent = st.recursive ? 'ค้นหา: รวมโฟลเดอร์ย่อย' : 'ค้นหา: เฉพาะโฟลเดอร์นี้';
    else scopeEl.textContent = 'Workspace (v:)';
    if (isRecent()) scopeEl.textContent = 'Recent — ไฟล์ที่แก้ไขล่าสุด (อ่านอย่างเดียว · 100 ล่าสุด)';
    if (isTrash()) scopeEl.textContent = 'Trash — กู้คืนได้ (นับรวมใน quota) · ลบถาวร/L้าง Trash ต้องยืนยัน';
    const emptyBtn = $('[data-act=emptytrash]');
    if (emptyBtn) { emptyBtn.hidden = !isTrash() || !st.entries.length; }
    elRecChip.hidden = !st.q.trim() || isRecent();
    elRecChip.textContent = `รวมโฟลเดอร์ย่อย: ${st.recursive ? 'เปิด' : 'ปิด'}`;

    elViewBtn.innerHTML = st.view === 'grid' ? svgGlyph.list : svgGlyph.grid;

    // entries
    elBody.replaceChildren();
    if (!st.entries.length) {
      const d = document.createElement('div');
      d.className = 'fs-empty';
      d.textContent = st.q.trim() ? 'ไม่พบไฟล์ที่ตรงกับคำค้น' : (isTrash() ? 'Trash ว่าง — ไม่มีไฟล์ที่ลบไว้' : isRecent() ? 'ยังไม่มีไฟล์ล่าสุด' : 'โฟลเดอร์นี้ว่าง — ลากไฟล์มาวาง หรือกดปุ่มอัปโหลด');
      elBody.appendChild(d);
    } else if (st.view === 'grid') {
      const grid = document.createElement('div');
      grid.className = 'fgrid';
      for (const e of st.entries) grid.appendChild(cardEl(e));
      elBody.appendChild(grid);
    } else {
      const list = document.createElement('div');
      list.className = 'flist';
      list.appendChild(listHeader());
      for (const e of st.entries) list.appendChild(rowEl(e));
      elBody.appendChild(list);
    }
    elCount.textContent = `${st.entries.length} รายการ${st.truncated ? ' (แสดงบางส่วน — ลองค้นหาให้เจาะจงขึ้น)' : ''}`;
    updateSelInfo();
  }

  function listHeader() {
    const h = document.createElement('div');
    h.className = 'frow fhead';
    const cols = [['name', 'ชื่อ'], ['size', 'ขนาด'], ['modified', 'แก้ไขล่าสุด'], ['type', 'ประเภท']];
    for (const [key, label] of cols) {
      const c = document.createElement('div');
      c.className = `c-${key === 'name' ? 'name' : key === 'size' ? 'size' : key === 'modified' ? 'mod' : 'type'}`;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label + (st.sort === key ? (st.order === 'asc' ? ' ↑' : ' ↓') : '');
      b.addEventListener('click', () => {
        if (st.sort === key) st.order = st.order === 'asc' ? 'desc' : 'asc';
        else { st.sort = key; st.order = 'asc'; }
        refresh(true);
      });
      c.appendChild(b);
      h.appendChild(c);
    }
    return h;
  }

  function cardEl(e) {
    const card = document.createElement('div');
    card.className = 'fcard' + (st.sel.has(e.path) ? ' sel' : '');
    card.dataset.path = e.path;
    card.draggable = true;
    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const kind = e.type === 'folder' ? 'folder' : kindOf(e.name);
    if (kind === 'image') {
      thumb.classList.add('img-thumb');
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = '';
      img.src = rawUrl(e.path);
      img.addEventListener('error', () => { thumb.classList.remove('img-thumb'); thumb.replaceChildren(); thumb.innerHTML = fileIcon('file', 40); });
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = fileIcon(kind, 40);
    }
    const nm = document.createElement('div');
    nm.className = 'fname';
    nm.textContent = e.name;
    nm.title = e.name;
    card.append(thumb, nm);
    wireItem(card, e);
    return card;
  }

  function rowEl(e) {
    const row = document.createElement('div');
    row.className = 'frow' + (st.sel.has(e.path) ? ' sel' : '');
    row.dataset.path = e.path;
    row.draggable = true;
    const kind = e.type === 'folder' ? 'folder' : kindOf(e.name);
    const cName = document.createElement('div'); cName.className = 'c-name';
    cName.innerHTML = fileIcon(kind, 20);
    const span = document.createElement('span'); span.textContent = e.name;
    cName.appendChild(span);
    const cSize = document.createElement('div'); cSize.className = 'c-size'; cSize.textContent = e.type === 'folder' ? '—' : fmtBytes(e.size);
    const cMod = document.createElement('div'); cMod.className = 'c-mod'; cMod.textContent = fmtTime(e.modified);
    const cType = document.createElement('div'); cType.className = 'c-type'; cType.textContent = e.type === 'folder' ? 'โฟลเดอร์' : kind;
    row.append(cName, cSize, cMod, cType);
    wireItem(row, e);
    return row;
  }

  function wireItem(el, e) {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const idx = st.entries.findIndex((x) => x.path === e.path);
      if (ev.shiftKey && st.lastIdx >= 0) {
        const [a, b] = [Math.min(st.lastIdx, idx), Math.max(st.lastIdx, idx)];
        if (!(ev.ctrlKey || ev.metaKey)) st.sel.clear();
        for (let i = a; i <= b; i++) st.sel.add(st.entries[i].path);
      } else if (ev.ctrlKey || ev.metaKey) {
        if (st.sel.has(e.path)) st.sel.delete(e.path); else st.sel.add(e.path);
        st.lastIdx = idx;
      } else {
        st.sel.clear(); st.sel.add(e.path); st.lastIdx = idx;
      }
      render();
      if (el.isConnected) { const again = elBody.querySelector(`[data-path="${cssEscape(e.path)}"]`); if (again) again.focus?.(); }
    });
    el.addEventListener('dblclick', () => openEntry(e));
    // touch long-press opens the same context menu as right-click
    let lpTimer = null;
    el.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse') return;
      const sx = ev.clientX, sy = ev.clientY;
      lpTimer = setTimeout(() => { lpTimer = null; itemMenu(e, sx, sy); }, 550);
      const cancel = (ev2) => {
        if (ev2.type === 'pointermove' && Math.hypot(ev2.clientX - sx, ev2.clientY - sy) < 8) return;
        if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
        el.removeEventListener('pointermove', cancel); el.removeEventListener('pointerup', cancel); el.removeEventListener('pointercancel', cancel);
      };
      el.addEventListener('pointermove', cancel);
      el.addEventListener('pointerup', cancel);
      el.addEventListener('pointercancel', cancel);
    });
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (!st.sel.has(e.path)) { st.sel.clear(); st.sel.add(e.path); st.lastIdx = st.entries.findIndex((x) => x.path === e.path); render(); }
      itemMenu(e, ev.clientX, ev.clientY);
    });
    el.addEventListener('dragstart', (ev) => {
      const paths = st.sel.has(e.path) ? [...st.sel] : [e.path];
      ev.dataTransfer.setData('application/x-muse-paths', JSON.stringify(paths));
      ev.dataTransfer.effectAllowed = 'move';
    });
    if (e.type === 'folder') {
      el.addEventListener('dragover', (ev) => {
        if ([...ev.dataTransfer.types].includes('application/x-muse-paths')) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; el.classList.add('drop'); }
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', async (ev) => {
        el.classList.remove('drop');
        const raw = ev.dataTransfer.getData('application/x-muse-paths');
        if (!raw) return;
        ev.preventDefault(); ev.stopPropagation();
        const paths = JSON.parse(raw);
        if (paths.includes(e.path)) return;
        await moveTo(paths, e.path);
      });
    }
  }

  function cssEscape(s) { return (window.CSS && CSS.escape) ? CSS.escape(s) : s.replace(/"/g, '\\"'); }

  async function openEntry(e) {
    if (e.trashId) return restoreItem(e);
    if (e.type === 'folder') return navTo(e.path);
    // file-type routing: text/code → Editor, images/PDF/others → Preview
    if (isEditableName(e.name)) return openEditorFile(e.path);
    openPreview(e.path, e);
  }

  function nav(p) { st.path = p; st.q = ''; elSearch.value = ''; st.sel.clear(); st.lastIdx = -1; layoutChanged(); refresh(); }

  async function mkDir() {
    if (isRecent() || isTrash()) { toast('มุมมองนี้เป็นแบบอ่าน/จัดการรายการเท่านั้น — กลับไปที่ Workspace ก่อนนะคะ', { err: true }); return; }
    const name = await promptDialog({ title: 'โฟลเดอร์ใหม่', text: `สร้างใน ${st.path}`, placeholder: 'ชื่อโฟลเดอร์' });
    if (!name) return;
    try { await api('/api/fs/mkdir', { method: 'POST', body: { dir: st.path, name } }); refresh(); }
    catch (e) { toast(e.message, { err: true }); }
  }
  async function mkFile() {
    if (isRecent() || isTrash()) { toast('มุมมองนี้เป็นแบบอ่าน/จัดการรายการเท่านั้น — กลับไปที่ Workspace ก่อนนะคะ', { err: true }); return; }
    const name = await promptDialog({ title: 'ไฟล์ใหม่', text: `สร้างใน ${st.path}`, placeholder: 'ชื่อไฟล์ เช่น note.txt' });
    if (!name) return;
    try { await api('/api/fs/touch', { method: 'POST', body: { dir: st.path, name } }); refresh(); }
    catch (e) { toast(e.message, { err: true }); }
  }

  async function inlineRename(e) {
    if (isRecent() || isTrash()) { toast('มุมมองนี้แก้ชื่อไม่ได้ — กลับไปที่ Workspace ก่อนนะคะ', { err: true }); return; }
    const el = elBody.querySelector(`[data-path="${cssEscape(e.path)}"]`);
    if (!el) return;
    const nameEl = el.querySelector('.fname') || el.querySelector('.c-name span');
    if (!nameEl) return;
    const input = document.createElement('input');
    input.className = 'input rename-input';
    input.value = e.name;
    nameEl.replaceChildren(input);
    input.focus();
    const dot = e.name.lastIndexOf('.');
    if (dot > 0) input.setSelectionRange(0, dot); else input.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      if (save && input.value && input.value !== e.name) {
        try { await api('/api/fs/rename', { method: 'POST', body: { path: e.path, name: input.value } }); }
        catch (err) { toast(err.message, { err: true }); }
      }
      refresh();
    };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  async function askCollision(conflictName) {
    if (st.batchMode) return st.batchMode;
    const r = await dialog({
      title: 'ชื่อซ้ำกัน',
      text: `มี "${conflictName}" อยู่แล้ว ต้องการทำอย่างไร?`,
      buttons: [
        { label: 'เก็บทั้งคู่', value: 'keep-both', primary: true },
        { label: 'แทนที่', value: 'replace' },
        { label: 'ยกเลิก', value: 'cancel' },
      ],
      checkbox: { label: 'ใช้ตัวเลือกนี้กับทุกรายการที่ซ้ำกัน' },
    });
    if (!r || !r.value || r.value === 'cancel') return 'cancel';
    if (r.checked) st.batchMode = r.value;
    return r.value;
  }

  async function moveTo(paths, dest) {
    st.batchMode = null;
    try {
      for (;;) {
        try {
          await api('/api/fs/move', { method: 'POST', body: { sources: paths, dest, mode: st.batchMode || undefined } });
          break;
        } catch (e) {
          if (e.status === 409 && e.data && e.data.conflict) {
            const m = await askCollision(e.data.conflict);
            if (m === 'cancel') return;
            st.batchMode = m;
            continue;
          }
          throw e;
        }
      }
      toast(`ย้ายไป ${dest} แล้ว`);
    } catch (e) { toast(e.message, { err: true }); }
    refresh();
  }

  async function copyTo(paths, dest) {
    st.batchMode = null;
    try {
      for (;;) {
        try {
          await api('/api/fs/copy', { method: 'POST', body: { sources: paths, dest, mode: st.batchMode || undefined } });
          break;
        } catch (e) {
          if (e.status === 409 && e.data && e.data.conflict) {
            const m = await askCollision(e.data.conflict);
            if (m === 'cancel') return;
            st.batchMode = m;
            continue;
          }
          throw e;
        }
      }
      toast(`คัดลอกไป ${dest} แล้ว`);
    } catch (e) { toast(e.message, { err: true }); }
    refresh();
  }

  async function paste(dest = st.path) {
    if (isRecent() || isTrash()) { toast('มุมมองนี้เป็นแบบอ่าน/จัดการรายการเท่านั้น — กลับไปที่ Workspace ก่อนนะคะ', { err: true }); return; }
    if (!st.clipboard) { toast('ยังไม่มีอะไรใน clipboard'); return; }
    if (st.clipboard.op === 'copy') await copyTo(st.clipboard.paths, dest);
    else await moveTo(st.clipboard.paths, dest);
  }

  function copyPath(e) {
    navigator.clipboard?.writeText(e.path).then(() => toast('คัดลอก path แล้ว')).catch(() => toast(e.path));
  }

  function showDetails(e) {
    dialog({
      title: e.name,
      text: (() => {
        const dl = document.createElement('dl');
        dl.className = 'pv-details';
        const rows = [
          ['ชื่อ', e.name], ['ประเภท', e.type === 'folder' ? 'โฟลเดอร์' : kindOf(e.name)],
          ['ขนาด', e.type === 'folder' ? '—' : fmtBytes(e.size)], ['แก้ไขล่าสุด', fmtTime(e.modified)],
          ['path', e.path], ['version', String(e.version ?? 1)],
        ];
        for (const [k, v] of rows) {
          const dt = document.createElement('dt'); dt.textContent = k;
          const dd = document.createElement('dd'); dd.textContent = v;
          dl.append(dt, dd);
        }
        return dl;
      })(),
      buttons: [{ label: 'ปิด', value: null, primary: true }],
    });
  }

  function itemMenu(e, x, y) {
    if (e.trashId) return trashMenu(e, x, y);
    if (isRecent()) {
      return openMenu([
        { label: e.type === 'folder' ? 'เปิดโฟลเดอร์' : (isEditableName(e.name) ? 'เปิดในเอดิเตอร์' : 'เปิดดู'), onClick: () => openEntry(e) },
        ...(e.type === 'file' && isEditableName(e.name) ? [{ label: 'ดูตัวอย่าง (อ่านอย่างเดียว)', onClick: () => openPreview(e.path, e) }] : []),
        { label: 'ดาวน์โหลด', onClick: () => downloadEntry(e), disabled: e.type === 'folder' },
        { sep: true },
        { label: 'คัดลอก path', onClick: () => copyPath(e) },
        { label: 'รายละเอียด', onClick: () => showDetails(e) },
      ], x, y);
    }
    const sel = selectedEntries();
    const paths = sel.length ? sel.map((s) => s.path) : [e.path];
    openMenu([
      { label: e.type === 'folder' ? 'เปิดโฟลเดอร์' : (isEditableName(e.name) ? 'เปิดในเอดิเตอร์' : 'เปิดดู'), onClick: () => openEntry(e) },
      ...(e.type === 'file' && isEditableName(e.name) ? [{ label: 'ดูตัวอย่าง (อ่านอย่างเดียว)', onClick: () => openPreview(e.path, e) }] : []),
      { sep: true },
      { label: 'เปลี่ยนชื่อ', onClick: () => inlineRename(e), disabled: paths.length !== 1 },
      { label: 'คัดลอก', onClick: () => { st.clipboard = { op: 'copy', paths }; toast(`คัดลอก ${paths.length} รายการ`); } },
      { label: 'ตัด (ย้าย)', onClick: () => { st.clipboard = { op: 'move', paths }; toast(`ตัด ${paths.length} รายการ`); } },
      ...(e.type === 'folder' ? [{ label: 'วางในโฟลเดอร์นี้', disabled: !st.clipboard, onClick: () => paste(e.path) }] : []),
      { sep: true },
      { label: 'ดาวน์โหลด', onClick: () => downloadEntry(e), disabled: e.type === 'folder' },
      { label: 'ส่งออก ZIP', onClick: () => zipExport(paths) },
      { label: 'ย้ายเข้า Trash', onClick: () => trashItems(paths) },
      { sep: true },
      { label: 'คัดลอก path', onClick: () => copyPath(e) },
      { label: 'รายละเอียด', onClick: () => showDetails(e) },
    ], x, y);
  }

  // ---------- uploads ----------
  function upRow(name, size) {
    elUploads.classList.remove('hidden');
    if (!elUploads.querySelector('.up-title')) {
      const t = document.createElement('div'); t.className = 'up-title';
      t.innerHTML = '<span>อัปโหลด</span><span></span>';
      elUploads.appendChild(t);
    }
    const row = document.createElement('div');
    row.className = 'up-row';
    row.innerHTML = '<div class="upname"><span class="n"></span><span class="p">0%</span></div><div class="bar"><i></i></div>';
    row.querySelector('.n').textContent = name;
    const bar = row.querySelector('.bar > i');
    const pctEl = row.querySelector('.p');
    elUploads.appendChild(row);
    return {
      progress(done) { const p = size ? Math.round((done / size) * 100) : 100; bar.style.width = `${p}%`; pctEl.textContent = `${p}%`; },
      done() { bar.style.width = '100%'; pctEl.textContent = 'เสร็จ ✓'; setTimeout(() => row.remove(), 1500); },
      error(msg) { row.querySelector('.bar').classList.add('err'); pctEl.textContent = 'ล้มเหลว'; row.title = msg; },
    };
  }

  async function uploadOne(file) {
    // preflight by name/size happens server-side at begin (refusals reported by name)
    let begun;
    try {
      for (;;) {
        try {
          begun = await api('/api/upload/begin', { method: 'POST', body: { dir: st.path, name: file.name, size: file.size, mode: st.batchMode || undefined } });
          break;
        } catch (e) {
          if (e.status === 409 && e.data && e.data.conflict) {
            const m = await askCollision(e.data.conflict);
            if (m === 'cancel') return;
            st.batchMode = m;
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      const reason = e.data && e.data.reason ? e.data.reason : e.message;
      toast(`ปฏิเสธ ${file.name}: ${reason}`, { err: true, timeout: 6000 });
      return;
    }
    const { uploadId, chunkSize } = begun;
    const row = upRow(file.name, file.size);
    try {
      let off = 0;
      while (off < file.size) {
        const buf = await file.slice(off, off + chunkSize).arrayBuffer();
        await api(`/api/upload/chunk?id=${uploadId}&offset=${off}`, { method: 'PUT', raw: buf, headers: { 'Content-Type': 'application/octet-stream' } });
        off += buf.byteLength;
        row.progress(off);
      }
      await api('/api/upload/complete', { method: 'POST', body: { id: uploadId } });
      row.done();
    } catch (e) {
      row.error(e.message);
      api('/api/upload/abort', { method: 'POST', body: { id: uploadId } }).catch(() => {});
      const reason = e.data && e.data.reason ? e.data.reason : e.message;
      toast(`อัปโหลด ${file.name} ไม่สำเร็จ: ${reason}`, { err: true, timeout: 6000 });
    }
  }

  async function uploadFiles(files) {
    if (isRecent() || isTrash()) { toast('มุมมองนี้เป็นแบบอ่าน/จัดการรายการเท่านั้น — กลับไปที่ Workspace ก่อนนะคะ', { err: true }); return; }
    if (!files || !files.length) return;
    st.batchMode = null;
    for (const f of files) await uploadOne(f);
    refresh();
    st.batchMode = null;
  }

  // ---------- events ----------
  root.querySelector('[data-act=back]').addEventListener('click', () => { const p = st.history.pop(); if (p !== undefined) nav(p); });
  root.querySelector('[data-act=up]').addEventListener('click', () => { if (isRecent() || isTrash()) return nav('v:/'); const p = parentOf(st.path); if (p) nav(p); });
  root.querySelector('[data-act=recent]').addEventListener('click', () => { if (isRecent()) return; st.history.push(st.path); nav(RECENT); });
  root.querySelector('[data-act=trash]').addEventListener('click', () => { if (isTrash()) return; st.history.push(st.path); nav(TRASH_SENTINEL); });
  root.querySelector('[data-act=emptytrash]').addEventListener('click', () => emptyTrash());
  elRecChip.addEventListener('click', () => { st.recursive = !st.recursive; st.lastIdx = -1; refresh(); });
  elSearch.addEventListener('input', () => {
    st.q = elSearch.value;
    clearTimeout(elSearch._t);
    elSearch._t = setTimeout(() => refresh(), 220);
  });
  $('[data-act=view]').addEventListener('click', () => { st.view = st.view === 'grid' ? 'list' : 'grid'; render(); layoutChanged(); });
  $('[data-act=newfolder]').addEventListener('click', mkDir);
  $('[data-act=newfile]').addEventListener('click', mkFile);
  $('[data-act=upload]').addEventListener('click', () => elFileInput.click());
  elFileInput.addEventListener('change', () => { uploadFiles([...elFileInput.files]); elFileInput.value = ''; });
  $('[data-act=sort]').addEventListener('click', (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const opt = (k, label) => ({ label, checked: st.sort === k, onClick: () => { st.sort = k; refresh(true); } });
    openMenu([
      { head: 'เรียงตาม' },
      opt('name', 'ชื่อ'), opt('size', 'ขนาด'), opt('type', 'ประเภท'), opt('modified', 'แก้ไขล่าสุด'),
      { sep: true },
      { label: st.order === 'asc' ? 'น้อย → มาก / ก → ฮ' : 'มาก → น้อย / ฮ → ก', onClick: () => { st.order = st.order === 'asc' ? 'desc' : 'asc'; refresh(true); } },
      { label: 'โฟลเดอร์ขึ้นก่อน', checked: st.foldersFirst, onClick: () => { st.foldersFirst = !st.foldersFirst; refresh(true); } },
    ], r.left, r.bottom + 4);
  });

  // drag & drop upload onto body (and empty surface)
  elBody.addEventListener('dragover', (ev) => {
    if ([...ev.dataTransfer.types].includes('Files')) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; elBody.classList.add('dragover'); }
  });
  elBody.addEventListener('dragleave', () => elBody.classList.remove('dragover'));
  elBody.addEventListener('drop', async (ev) => {
    elBody.classList.remove('dragover');
    if (ev.dataTransfer.getData('application/x-muse-paths')) {
      ev.preventDefault();
      const paths = JSON.parse(ev.dataTransfer.getData('application/x-muse-paths'));
      return moveTo(paths, st.path);
    }
    if (ev.dataTransfer.items && ev.dataTransfer.items.length) {
      // detect folder drops (unsupported): we can only read plain files
      const hasDir = [...ev.dataTransfer.items].some((it) => it.webkitGetAsEntry && it.webkitGetAsEntry() && it.webkitGetAsEntry().isDirectory);
      if (hasDir) {
        ev.preventDefault();
        toast('ลากโฟลเดอร์ยังไม่รองรับ — กรุณาเลือกไฟล์ภายในโฟลเดอร์แทน', { err: true, timeout: 5000 });
        return;
      }
      ev.preventDefault();
      uploadFiles([...ev.dataTransfer.files]);
    }
  });

  // context menu on empty body
  elBody.addEventListener('contextmenu', (ev) => {
    if (ev.target.closest('.fcard,.frow')) return;
    ev.preventDefault();
    if (isTrash()) {
      openMenu([
        { label: 'ล้าง Trash (ลบถาวรทั้งหมด)', disabled: !st.entries.length, onClick: () => emptyTrash() },
        { sep: true },
        { label: 'รีเฟรช', onClick: () => refresh(true) },
      ], ev.clientX, ev.clientY);
      return;
    }
    openMenu([
      { label: 'โฟลเดอร์ใหม่', onClick: mkDir },
      { label: 'ไฟล์ใหม่', onClick: mkFile },
      { label: 'อัปโหลดไฟล์', onClick: () => elFileInput.click() },
      { label: 'วาง', disabled: !st.clipboard, onClick: () => paste() },
      { sep: true },
      ...(!isRecent() ? [{ label: 'ส่งออก ZIP ทั้ง workspace', onClick: () => zipExport([]) }] : []),
      { label: 'รีเฟรช', onClick: () => refresh(true) },
    ], ev.clientX, ev.clientY);
  });

  // keyboard
  elBody.addEventListener('keydown', (ev) => {
    if (ev.target && ev.target.closest && ev.target.closest('input,textarea,select')) return; // let inline editors handle their keys
    const n = st.entries.length;
    if (!n) return;
    const cur = [...st.sel];
    const curIdx = cur.length ? st.entries.findIndex((e) => e.path === cur[0]) : -1;
    const move = (ni) => {
      ni = Math.max(0, Math.min(n - 1, ni));
      const e = st.entries[ni];
      st.sel.clear(); st.sel.add(e.path); st.lastIdx = ni;
      render();
      const el2 = elBody.querySelector(`[data-path="${cssEscape(e.path)}"]`);
      if (el2) { el2.setAttribute('tabindex', '-1'); el2.focus?.(); }
      ev.preventDefault();
    };
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') return move(curIdx < 0 ? 0 : curIdx + 1);
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') return move(curIdx < 0 ? 0 : curIdx - 1);
    if (ev.key === 'Enter') { const e = st.entries.find((x) => st.sel.has(x.path)); if (e) { openEntry(e); ev.preventDefault(); } return; }
    if (ev.key === 'F2') { const e = st.entries.find((x) => st.sel.has(x.path)); if (e) { inlineRename(e); ev.preventDefault(); } return; }
    if (ev.key === 'Delete' && !isRecent() && !isTrash() && st.sel.size) { trashItems([...st.sel]); ev.preventDefault(); return; }
    if (ev.key === 'Escape') { st.sel.clear(); render(); return; }
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 'c') { if (st.sel.size) { st.clipboard = { op: 'copy', paths: [...st.sel] }; toast(`คัดลอก ${st.sel.size} รายการ`); } ev.preventDefault(); return; }
    if (mod && ev.key.toLowerCase() === 'x') { if (st.sel.size) { st.clipboard = { op: 'move', paths: [...st.sel] }; toast(`ตัด ${st.sel.size} รายการ`); } ev.preventDefault(); return; }
    if (mod && ev.key.toLowerCase() === 'v') { paste(); ev.preventDefault(); return; }
    if (mod && ev.key.toLowerCase() === 'a') { st.entries.forEach((e) => st.sel.add(e.path)); render(); ev.preventDefault(); return; }
  });


  // ---------- Phase 4: Trash, download, ZIP export ----------
  function setTrashBadge(n, bytes) {
    const b = $('[data-el=trashbadge]');
    if (!b) return;
    if (n > 0) { b.classList.remove('hidden'); b.textContent = String(n); b.title = `${n} รายการ · ${fmtBytes(bytes || 0)}`; }
    else b.classList.add('hidden');
  }

  function downloadEntry(e) {
    const a = document.createElement('a');
    a.href = e.trashId ? `/api/trash/raw?id=${enc(e.trashId)}&download=1` : rawUrl(e.path, { download: true });
    a.download = e.name;
    document.body.appendChild(a); a.click(); a.remove();
  }

  function trashMenu(e, x, y) {
    openMenu([
      { label: 'กู้คืน', onClick: () => restoreItem(e) },
      { label: 'ดาวน์โหลด', onClick: () => downloadEntry(e), disabled: e.type === 'folder' },
      { sep: true },
      { label: 'ลบถาวร (ยืนยัน)', onClick: () => deletePermanent(e) },
    ], x, y);
  }

  async function trashItems(paths) {
    if (!paths.length) return;
    try {
      const res = await api('/api/trash/trash', { method: 'POST', body: { paths } });
      const ok = (res.results || []).filter((r) => r.ok);
      const bad = (res.results || []).filter((r) => !r.ok);
      if (bad.length) toast(`ย้ายไม่สำเร็จ ${bad.length} รายการ: ${bad[0].error}`, { err: true });
      if (!ok.length) return;
      refresh();
      const ids = ok.map((r) => r.id);
      toast(`ย้าย ${ok.length} รายการเข้า Trash`, {
        timeout: 8000,
        action: { label: 'เลิกทำ', onClick: async () => {
          for (const id of ids) {
            try { await api('/api/trash/restore', { method: 'POST', body: { id, mode: 'keep-both' } }); } catch { /* ignore */ }
          }
          toast('กู้คืนจาก Trash แล้ว');
          refresh();
        } },
      });
    } catch (e) { toast(`ย้ายเข้า Trash ไม่สำเร็จ: ${e.message}`, { err: true }); }
  }

  async function restoreItem(e) {
    try {
      const out = await api('/api/trash/restore', { method: 'POST', body: { id: e.trashId } });
      toast(`กู้คืนแล้ว: ${out.path}`);
      refresh();
      return out;
    } catch (err) {
      if (err.status === 409 && err.data && err.data.conflict) {
        const r = await dialog({
          title: 'ชื่อซ้ำกัน',
          text: `มี "${err.data.conflict}" อยู่ที่ ${parentOf(e.originalPath || 'v:/')} แล้ว — ต้องการทำอย่างไรคะ?`,
          buttons: [{ label: 'เก็บทั้งคู่', value: 'keep-both', primary: true }, { label: 'แทนที่', value: 'replace' }, { label: 'ยกเลิก', value: null }],
        });
        if (!r || !r.value) return null;
        try {
          const out = await api('/api/trash/restore', { method: 'POST', body: { id: e.trashId, mode: r.value } });
          toast(`กู้คืนแล้ว: ${out.path}`);
          refresh();
          return out;
        } catch (e2) { toast(`กู้คืนไม่สำเร็จ: ${e2.message}`, { err: true }); return null; }
      }
      toast(`กู้คืนไม่สำเร็จ: ${err.message}`, { err: true });
      return null;
    }
  }

  async function deletePermanent(e) {
    const r = await dialog({
      title: 'ลบถาวร?',
      text: `"${e.name}" จะถูกลบอย่างถาวร — กู้คืนไม่ได้ (${fmtBytes(e.size || 0)})`,
      buttons: [{ label: 'ลบถาวร', value: 'delete' }, { label: 'ยกเลิก', value: null, primary: true }],
    });
    if (!r || r.value !== 'delete') return;
    try { await api('/api/trash/delete', { method: 'POST', body: { id: e.trashId } }); toast(`ลบถาวรแล้ว: ${e.name}`); refresh(); }
    catch (err) { toast(`ลบไม่สำเร็จ: ${err.message}`, { err: true }); }
  }

  async function emptyTrash() {
    if (!st.entries.length && isTrash()) { toast('Trash ว่างอยู่'); return; }
    const r = await dialog({
      title: 'ล้าง Trash?',
      text: 'ไฟล์ทั้งหมดใน Trash จะถูกลบอย่างถาวร — กู้คืนไม่ได้',
      buttons: [{ label: 'ล้าง Trash', value: 'empty' }, { label: 'ยกเลิก', value: null, primary: true }],
    });
    if (!r || r.value !== 'empty') return;
    try { const out = await api('/api/trash/empty', { method: 'POST', body: {} }); toast(`ล้าง Trash แล้ว (${out.removed} รายการ)`); if (isTrash()) refresh(); else updateQuota(); setTrashBadge(0, 0); }
    catch (err) { toast(`ล้าง Trash ไม่สำเร็จ: ${err.message}`, { err: true }); }
  }

  function zipFilenameFrom(res) {
    const cd = res.headers.get('content-disposition') || '';
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
    if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
    return 'export.zip';
  }

  async function zipExport(paths) {
    const overlay = document.createElement('div');
    overlay.className = 'zip-bar';
    const txt = document.createElement('span'); txt.className = 'zip-txt'; txt.textContent = 'ZIP: กำลังเตรียม…';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.textContent = 'ยกเลิก';
    const fill = document.createElement('span'); fill.className = 'zip-fill';
    const bar = document.createElement('span'); bar.className = 'zip-track'; bar.appendChild(fill);
    overlay.append(txt, bar, cancel);
    root.appendChild(overlay);
    const ctrl = new AbortController();
    cancel.addEventListener('click', () => ctrl.abort());
    const params = new URLSearchParams();
    if (paths && paths.length) params.set('paths', paths.join(','));
    try {
      const res = await fetch('/api/zip' + (params.toString() ? '?' + params.toString() : ''), { credentials: 'same-origin', signal: ctrl.signal });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j && j.error) || `HTTP ${res.status}`);
      }
      const total = Number(res.headers.get('content-length')) || 0;
      const fname = zipFilenameFrom(res);
      const reader = res.body.getReader();
      const chunks = []; let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); got += value.length;
        if (total) { const pct = Math.min(100, Math.round((got / total) * 100)); txt.textContent = `ZIP ${pct}% · ${fmtBytes(got)} / ${fmtBytes(total)}`; fill.style.width = `${pct}%`; }
        else txt.textContent = `ZIP · ${fmtBytes(got)}`;
      }
      const blob = new Blob(chunks, { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast(`ส่งออก ZIP แล้ว: ${fname} (${fmtBytes(got)})`);
    } catch (e) {
      if (e.name === 'AbortError') toast('ยกเลิกการส่งออก ZIP แล้ว');
      else toast(`ส่งออก ZIP ไม่สำเร็จ: ${e.message}`, { err: true });
    } finally {
      overlay.remove();
    }
  }

  refresh();
  return win;
}
