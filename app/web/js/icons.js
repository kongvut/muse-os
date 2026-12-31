// Inline cutout-style artwork (no tile/frame). Soft clay look via simple shapes.
export function appArt(id, size = 44) {
  const s = `width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true"`;
  switch (id) {
    case 'files':
      return `<svg ${s}><path d="M6 14a4 4 0 0 1 4-4h9l3.5 4H38a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V14Z" fill="var(--accent-2)"/><path d="M6 19a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V19Z" fill="var(--accent)"/><rect x="13" y="23" width="22" height="3" rx="1.5" fill="#fff" opacity=".55"/></svg>`;
    case 'settings':
      return `<svg ${s}><path d="M24 6l2.6 4.6 5.2-1.1 1.7 5 5 2.1-1.6 5 3.6 4-4.3 3.1.4 5.4-5.3.7-3 4.5-4.8-2.5-4.8 2.5-3-4.5-5.3-.7.4-5.4-4.3-3.1 3.6-4-1.6-5 5-2.1 1.7-5 5.2 1.1L24 6Z" fill="var(--muted)" opacity=".85"/><circle cx="24" cy="24" r="6.5" fill="var(--surface)"/></svg>`;
    case 'terminal':
      return `<svg ${s}><rect x="5" y="8" width="38" height="32" rx="8" fill="#3A2F26"/><path d="M13 18l6 6-6 6" stroke="#9FD6A6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="22" y="29" width="12" height="2.6" rx="1.3" fill="#F4EBDD"/></svg>`;
    case 'editor':
      return `<svg ${s}><path d="M10 8h20l8 8v24H10V8Z" fill="var(--surface-3)"/><path d="M30 8l8 8h-8V8Z" fill="var(--accent-2)"/><rect x="16" y="22" width="16" height="2.4" rx="1.2" fill="var(--accent)"/><rect x="16" y="28" width="11" height="2.4" rx="1.2" fill="var(--muted)"/></svg>`;
    case 'system':
      return `<svg ${s}><circle cx="24" cy="26" r="15" fill="var(--surface-3)"/><path d="M24 26l7-7" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="26" r="3" fill="var(--accent-2)"/><rect x="14" y="6" width="20" height="4" rx="2" fill="var(--muted)" opacity=".55"/></svg>`;
    case 'preview':
      return `<svg ${s}><rect x="6" y="9" width="36" height="30" rx="7" fill="var(--accent)"/><circle cx="17" cy="19" r="4" fill="#FFD9A8"/><path d="M10 34l9-10 6 6 5-5 8 9H14a4 4 0 0 1-4-0Z" fill="#fff" opacity=".75"/></svg>`;
    default:
      return `<svg ${s}><rect x="8" y="8" width="32" height="32" rx="8" fill="var(--surface-3)"/></svg>`;
  }
}

export function fileIcon(kind, size = 26) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"`;
  if (kind === 'folder') return `<svg ${s}><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" fill="var(--accent-2)"/></svg>`;
  if (kind === 'image') return `<svg ${s}><rect x="3" y="5" width="18" height="14" rx="3" fill="var(--accent)"/><circle cx="8.5" cy="10" r="1.8" fill="#FFD9A8"/><path d="M5 17l5-5 3.5 3.5L16 13l3 4H5Z" fill="#fff" opacity=".8"/></svg>`;
  if (kind === 'pdf') return `<svg ${s}><path d="M6 3h8l4 4v14H6V3Z" fill="#E05A4E"/><text x="12" y="16" font-size="6" text-anchor="middle" fill="#fff" font-family="Geist, sans-serif" font-weight="700">PDF</text></svg>`;
  if (kind === 'text') return `<svg ${s}><path d="M6 3h9l3 3v15H6V3Z" fill="var(--muted)"/><rect x="8.5" y="9" width="7" height="1.6" rx=".8" fill="var(--surface)"/><rect x="8.5" y="12" width="7" height="1.6" rx=".8" fill="var(--surface)"/><rect x="8.5" y="15" width="5" height="1.6" rx=".8" fill="var(--surface)"/></svg>`;
  return `<svg ${s}><path d="M6 3h9l3 3v15H6V3Z" fill="var(--surface-3)"/></svg>`;
}

export function kindOf(name) {
  const n = name.toLowerCase();
  const ext = n.includes('.') ? n.slice(n.lastIndexOf('.') + 1) : '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'ico'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'html', 'htm', 'xml', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'sql', 'svg'].includes(ext)) return 'text';
  return 'file';
}

export const svgGlyph = {
  back: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
  up: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l7-7 7 7M12 5v14"/></svg>`,
  upload: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M12 4l-5 5M12 4l5 5M4 20h16"/></svg>`,
  newfolder: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>`,
  newfile: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6V3Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>`,
  search: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`,
  grid: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg>`,
  list: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>`,
  min: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>`,
  max: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>`,
};
