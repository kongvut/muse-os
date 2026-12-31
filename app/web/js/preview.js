// Preview app: images (zoom), PDF (sandboxed viewer), text (find/wrap), details for others.
import { api, rawUrl } from './api.js';
import { openWindow } from './wm.js';
import { kindOf } from './icons.js';
import { fmtBytes, fmtTime, toast } from './ui.js';

const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus']);
const MD_EXT = new Set(['md', 'markdown']);
function extOf(name) { const n = String(name).toLowerCase(); return n.includes('.') ? n.slice(n.lastIndexOf('.') + 1) : ''; }

const TEXT_MAX = 2 * 1024 * 1024; // 2 MiB preview cap

export function openPreview(vpath) {
  const root = document.createElement('div');
  root.className = 'pv';
  const name = vpath.slice(vpath.lastIndexOf('/') + 1);
  const win = openWindow({ appId: 'preview', title: `ดูตัวอย่าง — ${name}`, width: 720, height: 560, minWidth: 320, minHeight: 240, singleton: false, content: root });
  load(win, root, vpath, name);
  return win;
}

/** Opened from the desktop/dock icon: an empty Preview window that points at Files. */
export function openPreviewWindow() {
  const root = document.createElement('div');
  root.className = 'pv';
  root.innerHTML = `
    <div class="pv-empty">
      <div class="pv-empty-box">
        <strong>ยังไม่ได้เลือกไฟล์</strong>
        <span>เปิดไฟล์จากแอปไฟล์ (ดับเบิลคลิก) เพื่อดูตัวอย่างรูปภาพ · PDF · ข้อความ · Markdown · วิดีโอ/เสียง · รายการใน ZIP</span>
        <button type="button" class="btn btn-accent" data-act="open-files">เปิดแอปไฟล์</button>
      </div>
    </div>`;
  const win = openWindow({ appId: 'preview', title: 'ดูตัวอย่าง', width: 720, height: 560, minWidth: 320, minHeight: 240, singleton: false, content: root });
  root.querySelector('[data-act=open-files]').addEventListener('click', async () => {
    const m = await import('./files.js');
    m.openFilesWindow('v:/');
  });
  return win;
}

async function load(win, root, vpath, name) {
  const head = document.createElement('div'); head.className = 'pv-head';
  const body = document.createElement('div'); body.className = 'pv-body';
  root.append(head, body);

  let st;
  try { st = await api(`/api/fs/stat?path=${encodeURIComponent(vpath)}`); }
  catch (e) { body.textContent = `เปิดไฟล์ไม่ได้: ${e.message}`; return; }

  const titleEl = document.createElement('strong'); titleEl.className = 'pv-title'; titleEl.textContent = st.name;
  const meta = document.createElement('div'); meta.className = 'pv-meta';
  const kind = kindOf(st.name);
  const bits = [fmtBytes(st.size), fmtTime(st.modified), st.path];
  if (st.version) bits.push(`v${st.version}`);
  for (const b of bits) { const s = document.createElement('span'); s.className = 'pv-meta-item'; s.textContent = b; meta.appendChild(s); }
  const headMain = document.createElement('div'); headMain.className = 'pv-head-main';
  headMain.append(titleEl, meta);
  const tools = document.createElement('div'); tools.className = 'pv-head-tools';
  const dlBtn = document.createElement('a');
  dlBtn.className = 'btn btn-accent pv-download'; dlBtn.textContent = 'ดาวน์โหลด';
  dlBtn.href = rawUrl(vpath, { download: true });
  dlBtn.setAttribute('download', st.name);
  dlBtn.setAttribute('aria-label', `ดาวน์โหลด ${st.name}`);
  tools.appendChild(dlBtn);
  head.append(headMain, tools);

  const ext = extOf(st.name);
  if (kind === 'image') return renderImage(head, tools, body, st, vpath);
  if (kind === 'pdf') return renderPdf(head, tools, body, st, vpath);
  if (MD_EXT.has(ext)) return renderMarkdown(head, tools, body, st, vpath);
  if (VIDEO_EXT.has(ext)) return renderMedia(head, tools, body, st, vpath, 'video');
  if (AUDIO_EXT.has(ext)) return renderMedia(head, tools, body, st, vpath, 'audio');
  if (ext === 'zip') return renderZipList(head, tools, body, st, vpath);
  if (kind === 'text') return renderText(head, tools, body, st, vpath);
  return renderOther(body, st, kind);
}

function renderImage(head, tools, body, st, vpath) {
  body.classList.add('pv-body-image');
  const zoomWrap = document.createElement('div');
  zoomWrap.className = 'pv-zoom';
  const bFit = document.createElement('button'); bFit.className = 'btn btn-ghost btn-icon pv-zoom-fit';
  bFit.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
  bFit.title = 'พอดีหน้าต่าง'; bFit.setAttribute('aria-label', 'พอดีหน้าต่าง');
  const b100 = document.createElement('button'); b100.className = 'btn btn-ghost pv-zoom-fit'; b100.textContent = '100%'; b100.title = 'ขนาดจริง';
  const bMinus = document.createElement('button'); bMinus.className = 'btn btn-ghost btn-icon'; bMinus.textContent = '−'; bMinus.title = 'ซูมออก';
  const bPlus = document.createElement('button'); bPlus.className = 'btn btn-ghost btn-icon'; bPlus.textContent = '+'; bPlus.title = 'ซูมเข้า';
  const zLbl = document.createElement('span'); zLbl.className = 'chip pv-zoom-lbl'; zLbl.textContent = 'พอดี';
  zoomWrap.append(bMinus, zLbl, bPlus, bFit, b100);
  tools.appendChild(zoomWrap);

  const img = document.createElement('img');
  img.className = 'pv-img';
  img.alt = st.name;
  let zoom = null; // null = fit
  const apply = () => {
    if (zoom === null) { img.style.width = ''; img.style.height = ''; img.style.maxWidth = '100%'; img.style.maxHeight = '100%'; zLbl.textContent = 'พอดี'; }
    else { img.style.maxWidth = 'none'; img.style.maxHeight = 'none'; img.style.width = `${Math.round((img.naturalWidth || 1) * zoom)}px`; img.style.height = 'auto'; zLbl.textContent = `${Math.round(zoom * 100)}%`; }
  };
  img.addEventListener('load', () => {
    const dim = document.createElement('span');
    dim.className = 'pv-meta-item';
    dim.textContent = `${img.naturalWidth}×${img.naturalHeight}`;
    head.querySelector('.pv-meta').appendChild(dim);
    apply();
  });
  img.addEventListener('error', () => { body.textContent = 'โหลดรูปไม่สำเร็จ'; });
  img.src = rawUrl(vpath);
  bFit.addEventListener('click', () => { zoom = null; apply(); });
  b100.addEventListener('click', () => { zoom = 1; apply(); });
  bMinus.addEventListener('click', () => { zoom = Math.max(0.1, (zoom === null ? 1 : zoom) / 1.25); apply(); });
  bPlus.addEventListener('click', () => { zoom = Math.min(8, (zoom === null ? 1 : zoom) * 1.25); apply(); });
  body.appendChild(img);
}

function renderPdf(head, tools, body, st, vpath) {
  body.classList.add('pv-body-pdf');
  const note = document.createElement('span'); note.className = 'chip'; note.textContent = 'PDF viewer ของเบราว์เซอร์ (หน้าจอ/ซูม ใช้ของตัว viewer)';
  tools.appendChild(note);
  const frame = document.createElement('div'); frame.className = 'pv-pdf-frame';
  const embed = document.createElement('embed');
  embed.className = 'pv-pdf';
  embed.type = 'application/pdf';
  embed.src = rawUrl(vpath);
  const cap = document.createElement('div'); cap.className = 'pv-pdf-cap';
  cap.textContent = 'PDF viewer ของเบราว์เซอร์ — หากไม่แสดงผล ให้ดาวน์โหลดไฟล์ไปเปิดภายนอก';
  frame.append(embed, cap);
  body.appendChild(frame);
}

async function openInEditor(tools, vpath) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-ghost'; b.textContent = 'เปิดในเอดิเตอร์';
  b.addEventListener('click', async () => { const m = await import('./editor.js'); m.openEditorFile(vpath); });
  tools.appendChild(b);
}

async function renderText(head, tools, body, st, vpath) {
  body.classList.add('pv-body-text');
  openInEditor(tools, vpath);
  const wrapBtn = document.createElement('button'); wrapBtn.className = 'btn btn-ghost pv-wrap-btn'; wrapBtn.textContent = 'ตัดบรรทัด: เปิด'; wrapBtn.setAttribute('aria-pressed', 'true');
  const findInput = document.createElement('input'); findInput.className = 'input pv-find-input'; findInput.placeholder = 'ค้นหาในไฟล์'; findInput.setAttribute('aria-label', 'ค้นหาในไฟล์');
  const findBtn = document.createElement('button'); findBtn.className = 'btn btn-ghost'; findBtn.textContent = 'ถัดไป';
  const findWrap = document.createElement('div'); findWrap.className = 'pv-find';
  findWrap.append(findInput, findBtn);
  tools.append(findWrap, wrapBtn);

  const textWrap = document.createElement('div');
  textWrap.className = 'pv-text';
  const pre = document.createElement('pre');
  textWrap.appendChild(pre);
  body.appendChild(textWrap);

  let content = '';
  try {
    const res = await fetch(rawUrl(vpath), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    const dec = new TextDecoder('utf-8', { fatal: false });
    content = dec.decode(buf.slice(0, TEXT_MAX));
    if (buf.byteLength > TEXT_MAX || st.size > TEXT_MAX) content += '\n… (แสดงเฉพาะ 2 MiB แรก)';
  } catch (e) {
    body.textContent = `อ่านไฟล์ไม่สำเร็จ: ${e.message}`;
    return;
  }
  pre.textContent = content;

  let matchIdx = -1;
  const renderMatches = (term) => {
    if (!term) { pre.textContent = content; return; }
    const lower = content.toLowerCase();
    const t = term.toLowerCase();
    const frag = document.createDocumentFragment();
    let pos = 0, idx = 0, found = 0;
    while (true) {
      const i = lower.indexOf(t, pos);
      if (i < 0) break;
      if (i > pos) frag.appendChild(document.createTextNode(content.slice(pos, i)));
      const mark = document.createElement('mark');
      mark.textContent = content.slice(i, i + term.length);
      mark.dataset.idx = String(idx);
      if (idx === matchIdx) { mark.style.background = 'var(--accent)'; mark.style.color = '#fff'; }
      frag.appendChild(mark);
      found += 1; idx += 1; pos = i + term.length;
      if (found > 2000) break;
    }
    if (pos < content.length) frag.appendChild(document.createTextNode(content.slice(pos)));
    pre.replaceChildren(frag);
    return found;
  };

  findBtn.addEventListener('click', () => {
    const term = findInput.value.trim();
    if (!term) return;
    const n = renderMatches(term) || 0;
    if (!n) { toast('ไม่พบข้อความนั้น'); return; }
    matchIdx = (matchIdx + 1) % n;
    renderMatches(term);
    const el = pre.querySelector(`mark[data-idx="${matchIdx}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  });
  findInput.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { findBtn.click(); ev.preventDefault(); } });

  wrapBtn.addEventListener('click', () => {
    const off = textWrap.classList.toggle('off');
    wrapBtn.textContent = `ตัดบรรทัด: ${off ? 'ปิด' : 'เปิด'}`;
    wrapBtn.setAttribute('aria-pressed', String(!off));
  });
}

function renderOther(body, st, kind) {
  body.classList.add('pv-body-details');
  const wrap = document.createElement('div');
  wrap.className = 'pv-details-card';
  const note = document.createElement('p');
  note.className = 'pv-details-note';
  note.textContent = 'ยังไม่มีตัวดูตัวอย่างสำหรับไฟล์ชนิดนี้ — รองรับรูปภาพ · PDF · ข้อความ · Markdown · วิดีโอ/เสียง · รายการ ZIP';
  const dl = document.createElement('dl');
  dl.className = 'pv-details';
  const rows = [
    ['ชื่อ', st.name], ['ประเภท', kind], ['ขนาด', fmtBytes(st.size)],
    ['แก้ไขล่าสุด', fmtTime(st.modified)], ['path', st.path], ['version', String(st.version ?? 1)],
  ];
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
  wrap.append(note, dl);
  body.replaceChildren(wrap);
}


// ======================= Phase 4 previews =======================
function escHtml(x) {
  return String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Minimal, sanitised Markdown renderer: raw HTML is escaped first, so no HTML can pass through.
// Images are shown as placeholders (never loaded); links open in a new tab with noopener.
function mdInline(text) {
  let t = escHtml(text);
  t = t.replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, alt, src) => `<span class="md-img-ph" title="${src}">[รูป: ${alt || src}]</span>`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_, label, href) => {
    const safe = /^(https?:|mailto:)/i.test(href) ? href : null;
    return safe ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>` : label;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  t = t.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return t;
}

function mdToHtml(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inCode = false; let codeBuf = [];
  let listType = null; let listBuf = [];
  const flushList = () => { if (listType) { out.push(`<${listType}>${listBuf.map((li) => `<li>${mdInline(li)}</li>`).join('')}</${listType}>`); listType = null; listBuf = []; } };
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${mdInline(para.join(' '))}</p>`); para = []; } };
  for (const line of lines) {
    if (/^```/.test(line)) {
      if (inCode) { out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`); codeBuf = []; inCode = false; }
      else { flushList(); flushPara(); inCode = true; }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushList(); flushPara(); out.push(`<h${h[1].length}>${mdInline(h[2])}</h${h[1].length}>`); continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flushList(); flushPara(); out.push('<hr>'); continue; }
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      const t = ul ? 'ul' : 'ol';
      if (listType && listType !== t) flushList();
      listType = t; listBuf.push((ul || ol)[1]); continue;
    }
    const bq = /^>\s?(.*)$/.exec(line);
    if (bq) { flushList(); flushPara(); out.push(`<blockquote>${mdInline(bq[1])}</blockquote>`); continue; }
    if (!line.trim()) { flushList(); flushPara(); continue; }
    flushList();
    para.push(line.trim());
  }
  if (inCode) out.push(`<pre><code>${escHtml(codeBuf.join('\n'))}</code></pre>`);
  flushList(); flushPara();
  return out.join('\n');
}

async function renderMarkdown(head, tools, body, st, vpath) {
  body.classList.add('pv-body-md');
  openInEditor(tools, vpath);
  const wrapBtn = document.createElement('button');
  wrapBtn.type = 'button'; wrapBtn.className = 'btn btn-ghost pv-mode-btn'; wrapBtn.textContent = 'แสดง: เรนเดอร์';
  const note = document.createElement('span'); note.className = 'chip'; note.textContent = 'raw HTML ถูกปิด · รูปภาพไม่โหลด (placeholder)';
  tools.append(note, wrapBtn);

  const rendered = document.createElement('div');
  rendered.className = 'pv-md';
  const rawPre = document.createElement('pre');
  rawPre.className = 'pv-text'; rawPre.hidden = true;
  body.append(rendered, rawPre);

  let content = '';
  try {
    const res = await fetch(rawUrl(vpath), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    content = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, TEXT_MAX));
    if (buf.byteLength > TEXT_MAX || st.size > TEXT_MAX) content += '\n… (แสดงเฉพาะ 2 MiB แรก)';
  } catch (e) { body.textContent = `อ่านไฟล์ไม่สำเร็จ: ${e.message}`; return; }
  rendered.innerHTML = mdToHtml(content);
  rawPre.textContent = content;
  let mode = 'rendered';
  wrapBtn.addEventListener('click', () => {
    mode = mode === 'rendered' ? 'source' : 'rendered';
    rendered.hidden = mode !== 'rendered';
    rawPre.hidden = mode !== 'source';
    wrapBtn.textContent = mode === 'rendered' ? 'แสดง: เรนเดอร์' : 'แสดง: ต้นฉบับ';
  });
}

function renderMedia(head, tools, body, st, vpath, kind) {
  body.classList.add('pv-body-media', kind === 'audio' ? 'pv-body-audio' : 'pv-body-video');
  const note = document.createElement('span'); note.className = 'chip'; note.textContent = `${kind} — เล่นได้ถ้าเบราว์เซอร์รองรับ codec`;
  tools.appendChild(note);

  const wrap = document.createElement('div'); wrap.className = 'pv-media' + (kind === 'audio' ? ' pv-media-audio' : '');
  const media = document.createElement(kind);
  media.className = 'pv-player';
  media.preload = 'metadata';
  media.src = rawUrl(vpath);
  const ctrl = document.createElement('div'); ctrl.className = 'pv-ctrl';
  const play = document.createElement('button'); play.type = 'button'; play.className = 'btn pv-ctrl-btn'; play.textContent = '▶ เล่น';
  play.setAttribute('aria-label', 'เล่น/หยุด');
  const seek = document.createElement('input'); seek.type = 'range'; seek.className = 'slider pv-seek'; seek.min = '0'; seek.max = '100'; seek.step = '0.1'; seek.value = '0';
  seek.setAttribute('aria-label', 'ตำแหน่ง');
  const timeEl = document.createElement('span'); timeEl.className = 'pv-time'; timeEl.textContent = '0:00 / 0:00';
  const mute = document.createElement('button'); mute.type = 'button'; mute.className = 'btn pv-ctrl-btn'; mute.textContent = '🔊'; mute.setAttribute('aria-label', 'ปิด/เปิดเสียง');
  ctrl.append(play, seek, timeEl, mute);
  const errBox = document.createElement('div'); errBox.className = 'pv-media-err'; errBox.hidden = true;
  wrap.append(media, ctrl, errBox);
  body.appendChild(wrap);

  const fmtT = (s) => { if (!Number.isFinite(s)) return '0:00'; const m = Math.floor(s / 60); const ss = Math.floor(s % 60); return `${m}:${String(ss).padStart(2, '0')}`; };
  const updTime = () => { timeEl.textContent = `${fmtT(media.currentTime)} / ${fmtT(media.duration)}`; };
  play.addEventListener('click', () => { if (media.paused) media.play().catch(() => {}); else media.pause(); });
  media.addEventListener('play', () => { play.textContent = '⏸ หยุด'; });
  media.addEventListener('pause', () => { play.textContent = '▶ เล่น'; });
  media.addEventListener('timeupdate', () => { updTime(); if (media.duration) seek.value = String((media.currentTime / media.duration) * 100); });
  media.addEventListener('loadedmetadata', updTime);
  seek.addEventListener('input', () => { if (media.duration) media.currentTime = (Number(seek.value) / 100) * media.duration; });
  mute.addEventListener('click', () => { media.muted = !media.muted; mute.textContent = media.muted ? '🔇' : '🔊'; });
  media.addEventListener('error', () => {
    ctrl.hidden = true; media.hidden = true; errBox.hidden = false;
    errBox.textContent = '';
    const p = document.createElement('p');
    p.textContent = 'เบราว์เซอร์นี้เล่นไฟล์นี้ไม่ได้ (codec ไม่รองรับ) — ดาวน์โหลดไฟล์ไปเปิดด้วยโปรแกรมอื่นได้';
    const a = document.createElement('a'); a.className = 'btn'; a.textContent = 'ดาวน์โหลด'; a.href = rawUrl(vpath, { download: true }); a.setAttribute('download', st.name);
    errBox.append(p, a);
  });
}

async function renderZipList(head, tools, body, st, vpath) {
  body.classList.add('pv-body-zip');
  const note = document.createElement('span'); note.className = 'chip'; note.textContent = 'ZIP listing — metadata only (ไม่คลายไฟล์) · สูงสุด 1,000 entries';
  tools.appendChild(note);
  const box = document.createElement('div'); box.className = 'pv-zip';
  box.textContent = 'กำลังอ่าน ZIP…';
  body.appendChild(box);
  try {
    const data = await api(`/api/zip/list?path=${encodeURIComponent(vpath)}`);
    box.replaceChildren();
    const info = document.createElement('div'); info.className = 'muted pv-zip-info';
    info.textContent = `${data.entries.length}${data.truncated ? ` (แสดง ${data.entries.length} จาก ${data.totalEntries})` : ''} entries · archive ${fmtBytes(data.archiveBytes)}`;
    box.appendChild(info);
    for (const e of data.entries) {
      const row = document.createElement('div'); row.className = 'pv-zip-row';
      const n = document.createElement('span'); n.className = 'pv-zip-name'; n.textContent = e.name;
      const sz = document.createElement('span'); sz.className = 'pv-zip-size'; sz.textContent = fmtBytes(e.size);
      const dt = document.createElement('span'); dt.className = 'muted pv-zip-date'; dt.textContent = fmtTime(e.modified);
      row.append(n, sz, dt);
      box.appendChild(row);
    }
    if (data.truncated) { const t = document.createElement('div'); t.className = 'muted'; t.textContent = `… แสดงเฉพาะ ${data.entries.length} entries แรก`; box.appendChild(t); }
  } catch (e) {
    box.textContent = `อ่าน ZIP ไม่สำเร็จ: ${e.message}`;
  }
}
