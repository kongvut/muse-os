// Illustrated cutout icons (no tile/frame/mask): soft rounded objects with gentle
// gradients and warm cream keylines, drawn from scratch. No CSS drop shadows.
let artSeq = 0;

export function appArt(id, size = 44) {
  const p = `ia${++artSeq}`;
  const s = `width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true"`;
  switch (id) {
    case 'files':
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="10" y1="12" x2="34" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#72A3FF"/><stop offset=".5" stop-color="#3D76E8"/><stop offset="1" stop-color="#2454C7"/>
          </linearGradient>
          <linearGradient id="${p}b" x1="14" y1="18" x2="40" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#FFF7E8"/><stop offset=".55" stop-color="#F8E3C2"/><stop offset="1" stop-color="#ECCA99"/>
          </linearGradient>
          <linearGradient id="${p}c" x1="24" y1="5" x2="38" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#EAF5FF"/><stop offset="1" stop-color="#93C2FA"/>
          </linearGradient>
        </defs>
        <path d="M5 16c0-1.8 1.5-3.3 3.3-3.3h8.2c1 0 1.9.4 2.6 1.1l1.8 2c.7.7 1.6 1.2 2.6 1.2h8.5c1.8 0 3.3 1.5 3.3 3.3V32c0 2.8-2.2 5-5 5H10c-2.8 0-5-2.2-5-5V16Z" fill="url(#${p}a)" stroke="#FFF7EA" stroke-width="1.8" stroke-linejoin="round"/>
        <g transform="rotate(9 30 12)">
          <rect x="22" y="4" width="17.5" height="17.5" rx="3.2" fill="#FFFDF8" stroke="#FFF4E4" stroke-width="1.6"/>
          <rect x="24.3" y="6.3" width="12.9" height="11" rx="1.9" fill="url(#${p}c)"/>
          <circle cx="28" cy="9.5" r="1.7" fill="#FFC46B"/>
          <path d="M24.3 17.3c1.8-2.2 3.4-3.5 4.8-3.5 1.1 0 2 1 2.9 2.1.7.9 1.5 1.2 2.3.8l3.2-1.8v2.4a1.9 1.9 0 0 1-1.9 1.9h-9.4a1.9 1.9 0 0 1-1.9-1.9Z" fill="#7DC68F"/>
          <rect x="24.3" y="19.1" width="8.2" height="1.3" rx=".65" fill="#DCC7A8"/>
        </g>
        <path d="M9.5 22.4c0-1.9 1.6-3.4 3.5-3.4h8.3c1 0 2 .4 2.7 1.2l1.7 1.9c.7.8 1.7 1.2 2.7 1.2h10c1.9 0 3.5 1.6 3.5 3.5V34c0 2.8-2.2 5-5 5H14.5c-2.8 0-5-2.2-5-5V22.4Z" fill="url(#${p}b)" stroke="#FFF8EC" stroke-width="2" stroke-linejoin="round"/>
        <path d="M15 22.7h9.2" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity=".85"/>
        <path d="M12.3 38.9c2.6 1 15.8 1 23.2 0" stroke="#E3C79F" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>
      </svg>`;
    case 'terminal':
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="10" y1="8" x2="39" y2="41" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#AC7250"/><stop offset=".55" stop-color="#865638"/><stop offset="1" stop-color="#653E28"/>
          </linearGradient>
        </defs>
        <rect x="5.5" y="8.5" width="37" height="31.5" rx="9" fill="url(#${p}a)" stroke="#FFF6E9" stroke-width="2"/>
        <path d="M10.2 15.3c.8-2.7 3.2-4.5 6-4.5h8" stroke="#FFF" stroke-width="1.5" stroke-linecap="round" opacity=".2"/>
        <circle cx="13" cy="14.8" r="1.6" fill="#FF9F5A"/>
        <circle cx="17.9" cy="14.8" r="1.6" fill="#FFD39B"/>
        <circle cx="22.8" cy="14.8" r="1.6" fill="#7FA9F5"/>
        <path d="M14 20.6 21 26.6 14 32.6" stroke="#FFC37A" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M25.5 31.2h9.5" stroke="#FF9F5A" stroke-width="4" stroke-linecap="round"/>
      </svg>`;
    case 'editor':
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="12" y1="5" x2="34" y2="41" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#FFFBF3"/><stop offset=".55" stop-color="#FAEDD7"/><stop offset="1" stop-color="#EFD8B4"/>
          </linearGradient>
          <linearGradient id="${p}b" x1="27" y1="5" x2="37" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#EBD3AE"/><stop offset="1" stop-color="#DCBE93"/>
          </linearGradient>
          <linearGradient id="${p}c" x1="32" y1="24" x2="39" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#FFC581"/><stop offset=".5" stop-color="#FF9F5A"/><stop offset="1" stop-color="#EE7A36"/>
          </linearGradient>
        </defs>
        <path d="M12.5 5h14.9l9 9v21.2a4.3 4.3 0 0 1-4.3 4.3H12.5a4.3 4.3 0 0 1-4.3-4.3V9.3A4.3 4.3 0 0 1 12.5 5Z" fill="url(#${p}a)" stroke="#FFF7EA" stroke-width="2" stroke-linejoin="round"/>
        <path d="M27.4 5.2v6.6a3 3 0 0 0 3 3h6Z" fill="url(#${p}b)" stroke="#FFF7EA" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M16.4 17.4 12.8 21l3.6 3.6M27.8 17.4l3.6 3.6-3.6 3.6M22.8 16.5l-3.1 9" stroke="#2F63D9" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M12.6 28.6h11" stroke="#C9A87B" stroke-width="2" stroke-linecap="round" opacity=".75"/>
        <path d="M12.6 32.6h6.8" stroke="#DCC29D" stroke-width="2" stroke-linecap="round" opacity=".9"/>
        <g transform="rotate(45 35.5 31)">
          <rect x="32.4" y="18.6" width="6.2" height="5.6" rx="2.5" fill="#FFCCB4" stroke="#FFF7EA" stroke-width="1.4"/>
          <rect x="32.4" y="23.5" width="6.2" height="2" fill="#F3D9B3" stroke="#FFF7EA" stroke-width="1.2"/>
          <rect x="32.4" y="25" width="6.2" height="10.2" fill="url(#${p}c)" stroke="#FFF7EA" stroke-width="1.4"/>
          <path d="M32.4 35.1h6.2L35.5 41.5Z" fill="#FFE6C2" stroke="#FFF7EA" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M34.4 39.4h2.2L35.5 41.7Z" fill="#6B4A36"/>
          <path d="M33.7 26.2v7.4" stroke="#FFF" stroke-width="1" stroke-linecap="round" opacity=".35"/>
        </g>
      </svg>`;
    case 'preview':
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="8" y1="8" x2="30" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#C8E6FF"/><stop offset="1" stop-color="#86B9F7"/>
          </linearGradient>
          <linearGradient id="${p}b" x1="9" y1="21" x2="30" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#8FD69C"/><stop offset="1" stop-color="#4F9F6D"/>
          </linearGradient>
          <linearGradient id="${p}c" x1="25" y1="20" x2="42" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#6D9BFF"/><stop offset=".5" stop-color="#3B74E8"/><stop offset="1" stop-color="#2454C7"/>
          </linearGradient>
        </defs>
        <g transform="rotate(-7 20 22)">
          <rect x="5.5" y="6.5" width="29" height="31" rx="5" fill="#FFFDF8" stroke="#FFF4E6" stroke-width="2"/>
          <rect x="8.3" y="9.3" width="23.4" height="25.4" rx="3" fill="url(#${p}a)"/>
          <circle cx="14.6" cy="15.1" r="3.1" fill="#FFD17A"/>
          <ellipse cx="23.2" cy="14.2" rx="4" ry="1.7" fill="#FFF" opacity=".85"/>
          <path d="M8.3 30c3.4-5.8 6.6-8.8 9.4-8.8 2.2 0 4 1.8 5.7 4.2 1.3 1.9 3.1 2.8 4.8 2l3.5-1.9v6a3 3 0 0 1-3 3H11.3a3 3 0 0 1-3-3Z" fill="url(#${p}b)"/>
        </g>
        <circle cx="32.5" cy="29.5" r="10.7" stroke="#FFF8EE" stroke-width="2.6"/>
        <circle cx="32.5" cy="29.5" r="9.1" fill="#DCEBFF" fill-opacity=".5" stroke="url(#${p}c)" stroke-width="3.4"/>
        <path d="M26.6 26.2a7.2 7.2 0 0 1 3.6-3.6" stroke="#FFF" stroke-width="1.7" stroke-linecap="round" opacity=".8"/>
        <path d="M39.4 36.4l4.4 4.4" stroke="#FFF8EE" stroke-width="7.4" stroke-linecap="round"/>
        <path d="M39.4 36.4l4.4 4.4" stroke="url(#${p}c)" stroke-width="4.8" stroke-linecap="round"/>
      </svg>`;
    case 'system':
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="9" y1="7" x2="40" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#AC7250"/><stop offset=".55" stop-color="#875739"/><stop offset="1" stop-color="#6A422B"/>
          </linearGradient>
          <linearGradient id="${p}c" x1="14" y1="33" x2="34" y2="39" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#FFF7E8"/><stop offset="1" stop-color="#E8CFAB"/>
          </linearGradient>
        </defs>
        <rect x="5.5" y="7" width="37" height="24.5" rx="6.5" fill="url(#${p}a)" stroke="#FFF6E9" stroke-width="2"/>
        <rect x="9" y="10.4" width="30" height="17.2" rx="3.6" fill="#4B2F21"/>
        <path d="M12.4 23.2l4.3-4.6 3.6 2.6 4-5.9 4.2 3.6 4.4-4.4" stroke="#7FAAFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="32.9" cy="14.3" r="1.7" fill="#FFB05E"/>
        <rect x="20.8" y="31" width="6.4" height="4.8" fill="#E8CFAB"/>
        <rect x="13.2" y="34.2" width="21.6" height="5.3" rx="2.6" fill="url(#${p}c)" stroke="#FFF6E9" stroke-width="1.6"/>
        <circle cx="38.2" cy="28.4" r="2.3" fill="#FFB05E" stroke="#FFF6E9" stroke-width="1.2"/>
      </svg>`;
    case 'settings': {
      const teeth = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => `<rect x="19.2" y="4.6" width="9.6" height="10.4" rx="3.3" transform="rotate(${deg} 24 24)" fill="url(#${p}a)" stroke="#FFF8EC" stroke-width="1.8"/>`).join('');
      return `<svg ${s}>
        <defs>
          <linearGradient id="${p}a" x1="12" y1="6" x2="36" y2="42" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#FFFDF6"/><stop offset=".55" stop-color="#F9EDD8"/><stop offset="1" stop-color="#ECD4AF"/>
          </linearGradient>
          <linearGradient id="${p}b" x1="17" y1="17" x2="31" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#7AA6FF"/><stop offset=".5" stop-color="#3B74E8"/><stop offset="1" stop-color="#2454C7"/>
          </linearGradient>
        </defs>
        ${teeth}
        <circle cx="24" cy="24" r="13.4" fill="url(#${p}a)" stroke="#FFF8EC" stroke-width="1.8"/>
        <circle cx="24" cy="24" r="11" stroke="#EBD4B0" stroke-width="1.2" opacity=".65"/>
        <circle cx="24" cy="24" r="8.1" fill="url(#${p}b)" stroke="#FFF9EE" stroke-width="1.5"/>
        <ellipse cx="21.1" cy="20.8" rx="2.5" ry="1.8" fill="#FFF" opacity=".38" transform="rotate(-32 21.1 20.8)"/>
        <rect x="29.2" y="35.8" width="15.2" height="7.4" rx="3.7" fill="#FFFBF3" stroke="#E9D1AC" stroke-width="1.3"/>
        <path d="M32 39.5h9.6" stroke="#D9BE96" stroke-width="1.6" stroke-linecap="round"/>
        <circle cx="36.4" cy="39.5" r="2.3" fill="url(#${p}b)" stroke="#FFF9EE" stroke-width="1.1"/>
      </svg>`;
    }
    default:
      return `<svg ${s}><circle cx="24" cy="24" r="14" fill="#B7A78F"/></svg>`;
  }
}
export function fileIcon(kind, size = 26) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"`;
  if (kind === 'folder') {
    return `<svg ${s}>
      <path d="M5 6.4h5.6a1.6 1.6 0 0 1 1.2.6l1 1.2a1.6 1.6 0 0 0 1.2.6h5a2.2 2.2 0 0 1 2.2 2.2V16.8a2.6 2.6 0 0 1-2.6 2.6H5.4a2.6 2.6 0 0 1-2.6-2.6V8.4A2 2 0 0 1 5 6.4Z" fill="#FFE9D2" stroke="#E8823A" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>`;
  }
  if (kind === 'image') {
    return `<svg ${s}>
      <rect x="3" y="4" width="18" height="16" rx="3.6" fill="#E8F1FF" stroke="#3B74E0" stroke-width="1.8"/>
      <circle cx="8.2" cy="9" r="1.9" fill="#FFAE70"/>
      <path d="M5 17.5l3.8-4.2 3.2 3.2 2.6-2.6 4 4" stroke="#3B74E0" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  if (kind === 'pdf') {
    return `<svg ${s}>
      <path d="M7.2 3.2h7.3l4.9 4.9v10.5a2.4 2.4 0 0 1-2.4 2.4H7.2a2.4 2.4 0 0 1-2.4-2.4V5.6a2.4 2.4 0 0 1 2.4-2.4Z" fill="#FFE1DC" stroke="#E4655C" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M14.5 3.3v3.1a2 2 0 0 0 2 2h2.9Z" fill="#FFC7BE" stroke="#E4655C" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M8.3 10.5h7.1v6.8L12 15l-3.7 2.3v-6.8Z" fill="#FFF8F5" stroke="#E4655C" stroke-width="1.6" stroke-linejoin="round"/>
    </svg>`;
  }
  if (kind === 'text') {
    return `<svg ${s}>
      <path d="M7.2 3.2h7.3l4.9 4.9v10.5a2.4 2.4 0 0 1-2.4 2.4H7.2a2.4 2.4 0 0 1-2.4-2.4V5.6a2.4 2.4 0 0 1 2.4-2.4Z" fill="#FFF4E2" stroke="#C9A87B" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M14.5 3.3v3.1a2 2 0 0 0 2 2h2.9Z" fill="#F6DFBA" stroke="#C9A87B" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M8 11h6" stroke="#5B8EEA" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M8 14.2h7.2M8 17.4h4.6" stroke="#B49A79" stroke-width="1.7" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg ${s}>
    <path d="M7.2 3.2h7.3l4.9 4.9v10.5a2.4 2.4 0 0 1-2.4 2.4H7.2a2.4 2.4 0 0 1-2.4-2.4V5.6a2.4 2.4 0 0 1 2.4-2.4Z" fill="#F4ECDF" stroke="#B7A48B" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M14.5 3.3v3.1a2 2 0 0 0 2 2h2.9Z" fill="#E7D8C2" stroke="#B7A48B" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M8 12h7.2M8 15.2h4.6" stroke="#9B8A74" stroke-width="1.7" stroke-linecap="round"/>
  </svg>`;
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
