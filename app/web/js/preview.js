// Preview app: images (zoom), PDF (sandboxed viewer), text (find/wrap), details for others.
import { api, rawUrl } from './api.js';
import { openWindow } from './wm.js';
import { kindOf } from './icons.js';
import { fmtBytes, fmtTime, toast } from './ui.js';

const TEXT_MAX = 2 * 1024 * 1024; // 2 MiB preview cap

export function openPreview(vpath) {
  const root = document.createElement('div');
  root.className = 'pv';
  const name = vpath.slice(vpath.lastIndexOf('/') + 1);
  const win = openWindow({ appId: 'preview', title: `ดูตัวอย่าง — ${name}`, width: 720, height: 560, minWidth: 320, minHeight: 240, singleton: false, content: root });
  load(win, root, vpath, name);
  return win;
}

async function load(win, root, vpath, name) {
  const head = document.createElement('div'); head.className = 'pv-head';
  const body = document.createElement('div'); body.className = 'pv-body';
  root.append(head, body);

  let st;
  try { st = await api(`/api/fs/stat?path=${encodeURIComponent(vpath)}`); }
  catch (e) { body.textContent = `เปิดไฟล์ไม่ได้: ${e.message}`; return; }

  const titleEl = document.createElement('strong'); titleEl.textContent = st.name;
  const meta = document.createElement('div'); meta.className = 'pv-meta';
  const kind = kindOf(st.name);
  const bits = [fmtBytes(st.size), fmtTime(st.modified), st.path];
  if (st.version) bits.push(`v${st.version}`);
  for (const b of bits) { const s = document.createElement('span'); s.textContent = b; meta.appendChild(s); }
  head.append(titleEl, meta);

  if (kind === 'image') return renderImage(head, body, st, vpath);
  if (kind === 'pdf') return renderPdf(head, body, st, vpath);
  if (kind === 'text') return renderText(head, body, st, vpath);
  return renderOther(body, st, kind);
}

function renderImage(head, body, st, vpath) {
  const zoomWrap = document.createElement('div');
  zoomWrap.style.cssText = 'display:flex;gap:6px;align-items:center;margin-left:auto;';
  const bFit = document.createElement('button'); bFit.className = 'btn btn-ghost btn-icon'; bFit.textContent = 'พอดี'; bFit.title = 'พอดีหน้าต่าง';
  const b100 = document.createElement('button'); b100.className = 'btn btn-ghost btn-icon'; b100.textContent = '100%'; b100.title = 'ขนาดจริง';
  const bMinus = document.createElement('button'); bMinus.className = 'btn btn-ghost btn-icon'; bMinus.textContent = '−'; bMinus.title = 'ซูมออก';
  const bPlus = document.createElement('button'); bPlus.className = 'btn btn-ghost btn-icon'; bPlus.textContent = '+'; bPlus.title = 'ซูมเข้า';
  const zLbl = document.createElement('span'); zLbl.className = 'chip'; zLbl.textContent = 'พอดี';
  zoomWrap.append(bMinus, zLbl, bPlus, bFit, b100);
  head.appendChild(zoomWrap);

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

function renderPdf(head, body, st, vpath) {
  const note = document.createElement('span'); note.className = 'chip'; note.textContent = 'PDF viewer ของเบราว์เซอร์ (หน้าจอ/ซูม ใช้ของตัว viewer)';
  head.appendChild(note);
  const embed = document.createElement('embed');
  embed.className = 'pv-pdf';
  embed.type = 'application/pdf';
  embed.src = rawUrl(vpath);
  body.appendChild(embed);
}

async function renderText(head, body, st, vpath) {
  const wrapBtn = document.createElement('button'); wrapBtn.className = 'btn btn-ghost'; wrapBtn.textContent = 'ตัดบรรทัด: เปิด';
  const findInput = document.createElement('input'); findInput.className = 'input'; findInput.style.width = '150px'; findInput.placeholder = 'ค้นหาในไฟล์'; findInput.setAttribute('aria-label', 'ค้นหาในไฟล์');
  const findBtn = document.createElement('button'); findBtn.className = 'btn btn-ghost'; findBtn.textContent = 'ถัดไป';
  const findWrap = document.createElement('div'); findWrap.className = 'pv-find';
  findWrap.append(findInput, findBtn);
  head.append(findWrap, wrapBtn);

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
      if (idx === matchIdx) mark.style.background = 'var(--accent)';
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
  });
}

function renderOther(body, st, kind) {
  const dl = document.createElement('dl');
  dl.className = 'pv-details';
  const rows = [
    ['ชื่อ', st.name], ['ประเภท', kind], ['ขนาด', fmtBytes(st.size)],
    ['แก้ไขล่าสุด', fmtTime(st.modified)], ['path', st.path], ['version', String(st.version ?? 1)],
  ];
  const note = document.createElement('p');
  note.style.cssText = 'grid-column:1/-1;color:var(--muted);font-size:.82rem;margin:0 0 8px;';
  note.textContent = 'ยังไม่มีตัวดูตัวอย่างสำหรับไฟล์ชนิดนี้ (Phase 1 ดูได้เฉพาะรูปภาพ / PDF / ข้อความ)';
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
  const wrap = document.createElement('div');
  wrap.className = 'pv-details';
  wrap.append(note, dl);
  body.replaceChildren(wrap);
}
