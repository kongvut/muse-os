// Inline cutout-style artwork (no tile/frame). Soft clay objects: solid clay fills with
// top-left highlights and bottom-right shade bands; the contour shadow comes from CSS
// (.di-art drop-shadow) so the same art reads on the cream and cocoa desktops.
export function appArt(id, size = 44) {
  const s = `width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true"`;
  switch (id) {
    case 'files':
      return `<svg ${s}>
        <path d="M6 15.5C6 13.6 7.6 12 9.5 12h7.3c1 0 1.9.4 2.6 1.1l1.8 1.9h17.3c1.9 0 3.5 1.6 3.5 3.5V35c0 2.2-1.8 4-4 4H10c-2.2 0-4-1.8-4-4V15.5Z" fill="#F08A3E"/>
        <rect x="28" y="16.2" width="12" height="7" rx="2" fill="#FFF5E6"/>
        <rect x="31" y="18.6" width="6" height="1.6" rx=".8" fill="#7FA9F5"/>
        <path d="M6 21c0-2.2 1.8-4 4-4h28c2.2 0 4 1.8 4 4v14c0 2.2-1.8 4-4 4H10c-2.2 0-4-1.8-4-4V21Z" fill="#FFA95F"/>
        <path d="M6 31.5h36V35c0 2.2-1.8 4-4 4H10c-2.2 0-4-1.8-4-4v-3.5Z" fill="#B85A1F" opacity=".28"/>
        <path d="M11 21.6h13" stroke="#FFDDB8" stroke-width="2.2" stroke-linecap="round" opacity=".9"/>
      </svg>`;
    case 'terminal':
      return `<svg ${s}>
        <path d="M13 13.5 25 24 13 34.5" stroke="#2F63D9" stroke-width="7.6" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.2 15.2 24.2 22.7" stroke="#8FB3FF" stroke-width="2.1" stroke-linecap="round" opacity=".85"/>
        <path d="M15.4 33 22.6 27" stroke="#1B46A8" stroke-width="2" stroke-linecap="round" opacity=".45"/>
        <rect x="27.5" y="30.5" width="14" height="7.2" rx="3.6" fill="#FFA95F"/>
        <rect x="29.8" y="32.2" width="8.2" height="1.8" rx=".9" fill="#FFDDB8" opacity=".95"/>
        <path d="M31 37.7h8.5" stroke="#B85A1F" stroke-width="1.6" stroke-linecap="round" opacity=".45"/>
      </svg>`;
    case 'editor':
      return `<svg ${s}>
        <g transform="rotate(45 24 24)">
          <rect x="18.5" y="6.8" width="11" height="7.4" rx="3.4" fill="#FFC6A1"/>
          <rect x="18.5" y="12.6" width="11" height="3" fill="#E9DAC4"/>
          <rect x="18.5" y="15" width="11" height="16.4" fill="#E4655C"/>
          <rect x="20.1" y="16.6" width="2.1" height="13" rx="1.05" fill="#FFABA2" opacity=".85"/>
          <rect x="27" y="16.6" width="1.7" height="13" fill="#B84540" opacity=".4"/>
          <path d="M18.5 31h11L24 42l-5.5-11Z" fill="#FFD9B0"/>
          <path d="M21.6 37.4h4.8L24 42l-2.4-4.6Z" fill="#4A3A2E"/>
        </g>
      </svg>`;
    case 'preview':
      return `<svg ${s}>
        <path d="M5.5 24C10 16.6 16.5 13 24 13s14 3.6 18.5 11C38 31.4 31.5 35 24 35S10 31.4 5.5 24Z" fill="#8A67E8"/>
        <path d="M9.6 31.1C13.6 33.9 18.5 35 24 35c6.8 0 13-3.2 17.4-9.2-2.4 4.6-8.8 11-17.8 11-7.4 0-12.1-3.2-14-5.7Z" fill="#5A3EB8" opacity=".5"/>
        <path d="M9.8 24c3.2-5.2 8.2-7.5 14.2-7.5S35 18.8 38.2 24c-3.2 5.2-8.2 7.5-14.2 7.5S13 29.2 9.8 24Z" fill="#FFF6EA"/>
        <circle cx="24" cy="24" r="6.7" fill="#6C4FD8"/>
        <circle cx="24" cy="24" r="3.2" fill="#241A52"/>
        <circle cx="21.9" cy="21.7" r="1.55" fill="#FFFFFF" opacity=".95"/>
        <path d="M9.4 21.6c4-5 9.3-7.4 15-7.6" stroke="#C9B8FF" stroke-width="1.8" stroke-linecap="round" opacity=".8"/>
      </svg>`;
    case 'system':
      return `<svg ${s}>
        <circle cx="24" cy="24" r="17" fill="#2FA97C"/>
        <path d="M24 41c-8.6 0-15.8-6-17-14.2 1 9.8 8.2 17 17 17 7.6 0 14.2-5 16.4-12.2C38 37.7 31.8 41 24 41Z" fill="#136B4C" opacity=".38"/>
        <circle cx="24" cy="24" r="12.4" fill="#FBF3E4"/>
        <path d="M14.6 21.4a10.3 10.3 0 0 1 18.8 0" stroke="#2FA97C" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M24 25.2 30.4 18.6" stroke="#E4655C" stroke-width="3" stroke-linecap="round"/>
        <circle cx="24" cy="25.2" r="2.5" fill="#245F4C"/>
        <path d="M11.9 15.6a14.6 14.6 0 0 1 16.4-5" stroke="#B8EFD9" stroke-width="2" stroke-linecap="round" opacity=".8"/>
      </svg>`;
    case 'settings':
      return `<svg ${s}>
        <g fill="#E2A93B">
          <rect x="20.9" y="4.4" width="6.2" height="11" rx="3.1"/>
          <rect x="20.9" y="32.6" width="6.2" height="11" rx="3.1"/>
          <rect x="4.4" y="20.9" width="11" height="6.2" rx="3.1"/>
          <rect x="32.6" y="20.9" width="11" height="6.2" rx="3.1"/>
          <rect x="20.9" y="4.4" width="6.2" height="11" rx="3.1" transform="rotate(45 24 24)"/>
          <rect x="20.9" y="32.6" width="6.2" height="11" rx="3.1" transform="rotate(45 24 24)"/>
          <rect x="4.4" y="20.9" width="11" height="6.2" rx="3.1" transform="rotate(45 24 24)"/>
          <rect x="32.6" y="20.9" width="11" height="6.2" rx="3.1" transform="rotate(45 24 24)"/>
          <path fill-rule="evenodd" d="M24 12.2a11.8 11.8 0 1 0 0 23.6 11.8 11.8 0 0 0 0-23.6Zm0 7.6a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4Z"/>
        </g>
        <path d="M13.7 17.3a12.1 12.1 0 0 1 12.1-4.4" stroke="#FFE3A6" stroke-width="2.1" stroke-linecap="round" opacity=".85"/>
        <path d="M24 40.2c-7.2 0-13.3-4.7-15.5-11.2 1.6 7.5 8.3 12.8 15.5 12.8 7.2 0 13.7-4.8 15.6-11.8-2.2 6-8.4 10.2-15.6 10.2Z" fill="#A76B1B" opacity=".34"/>
      </svg>`;
    default:
      return `<svg ${s}><circle cx="24" cy="24" r="14" fill="#B7A78F"/></svg>`;
  }
}

export function fileIcon(kind, size = 26) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"`;
  if (kind === 'folder') {
    return `<svg ${s}>
      <path d="M2.5 7.2A2.2 2.2 0 0 1 4.7 5h4.1c.6 0 1.2.3 1.6.8l1 1.2h7.9A2.2 2.2 0 0 1 21.5 9.2V17a2.2 2.2 0 0 1-2.2 2.2H4.7A2.2 2.2 0 0 1 2.5 17V7.2Z" fill="#F08A3E"/>
      <path d="M2.5 10.2a2.2 2.2 0 0 1 2.2-2.2h14.6a2.2 2.2 0 0 1 2.2 2.2V17a2.2 2.2 0 0 1-2.2 2.2H4.7A2.2 2.2 0 0 1 2.5 17V10.2Z" fill="#FFA95F"/>
      <path d="M5.7 10.9h7.4" stroke="#FFDDB8" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`;
  }
  if (kind === 'image') {
    return `<svg ${s}>
      <rect x="2.5" y="4.5" width="19" height="15" rx="3.2" fill="#DCE8FF"/>
      <circle cx="8" cy="9.2" r="1.7" fill="#FFB05E"/>
      <path d="M2.6 16.2l4.8-4.1c.6-.5 1.5-.5 2.1 0L13 15l3-2.5c.6-.5 1.5-.5 2.1 0l3.3 2.9v1.4a2.4 2.4 0 0 1-2.4 2.4H5a2.4 2.4 0 0 1-2.4-2.4v-.6Z" fill="#4E86E8"/>
      <path d="M14.2 14.1l2.8-1.6c.6-.4 1.4-.4 2 0l2.4 1.7" fill="#79A6F6" opacity=".7"/>
    </svg>`;
  }
  if (kind === 'pdf') {
    return `<svg ${s}>
      <path d="M6 3.2h7.2L19 8.4v10.4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2Z" fill="#E35D52"/>
      <path d="M13.2 3.3v3.3a1.9 1.9 0 0 0 1.9 1.9h3.7" fill="#F7A39B"/>
      <path d="M8.3 10.6h6.8v6.2l-3.4-2.1-3.4 2.1v-6.2Z" fill="#FFF4EA" opacity=".94"/>
    </svg>`;
  }
  if (kind === 'text') {
    return `<svg ${s}>
      <path d="M6.2 3.2h7.2L18.8 8.6v10.2a2 2 0 0 1-2 2H6.2a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2Z" fill="#F8E9D0" stroke="#C6A87D" stroke-width="1"/>
      <path d="M13.2 3.4v3.4a1.9 1.9 0 0 0 1.9 1.9h3.4" fill="#F0C58C" stroke="#C6A87D" stroke-width="1" stroke-linejoin="round"/>
      <path d="M8 11h6.3" stroke="#5B8EEA" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M8 14h7.4M8 17h4.8" stroke="#A89376" stroke-width="1.5" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg ${s}>
    <path d="M6.2 3.2h7.2L18.8 8.6v10.2a2 2 0 0 1-2 2H6.2a2 2 0 0 1-2-2V5.2a2 2 0 0 1 2-2Z" fill="#E9DFCF" stroke="#B7A48B" stroke-width="1"/>
    <path d="M13.2 3.4v3.4a1.9 1.9 0 0 0 1.9 1.9h3.4" fill="#CDBBA0" stroke="#B7A48B" stroke-width="1" stroke-linejoin="round"/>
    <path d="M8 12h7.4M8 15.2h5" stroke="#93836E" stroke-width="1.5" stroke-linecap="round"/>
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
