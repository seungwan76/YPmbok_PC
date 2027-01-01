/* =========================================================================
 * YPmbok Unified Editor Engine (YPmd-aligned UI, Menu, Light/Dark Themes)
 * Shared by: glist.html (Group List), memo.html (Memo), list.html (List)
 * 100% offline, zero external dependencies.
 * ========================================================================= */
(function () {
  'use strict';

  const THEME_KEY = 'ypmbok_editor_theme';

  // Lucide-matched crisp SVG icons (24x24 viewBox, stroke-width 2)
  const ICONS = {
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'h1': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
    'h2': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
    'h3': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2"/><path d="M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2"/>',
    'h4': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17 10v3a1 1 0 0 0 1 1h3"/><path d="M21 10v8"/>',
    'list': '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
    'list-ordered': '<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    'list-checks': '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
    'indent': '<polyline points="3 8 7 12 3 16"/><line x1="21" x2="11" y1="12" y2="12"/><line x1="21" x2="11" y1="6" y2="6"/><line x1="21" x2="11" y1="18" y2="18"/>',
    'outdent': '<polyline points="7 8 3 12 7 16"/><line x1="21" x2="11" y1="12" y2="12"/><line x1="21" x2="11" y1="6" y2="6"/><line x1="21" x2="11" y1="18" y2="18"/>',
    'bold': '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
    'italic': '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
    'strike': '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
    'link': '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/>',
    'image-plus': '<path d="M16 5h6"/><path d="M19 2v6"/><path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/><circle cx="9" cy="9" r="2"/>',
    'table': '<path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2V9M9 21H5a2 2 0 0 1-2-2V9m0 0h18"/>',
    'card-box': '<rect width="18" height="18" x="3" y="3" rx="2"/><line x1="3" x2="21" y1="9" y2="9"/><line x1="7" x2="15" y1="14" y2="14"/>',
    'file-code': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m10 13-2 2 2 2"/><path d="m14 17 2-2-2-2"/>',
    'file-output': '<path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M4 7V4a2 2 0 0 1 2-2 2 2 0 0 0-2 2"/><path d="M4 22h14a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v4"/><path d="M2 15h10"/><path d="m5 12-3 3 3 3"/>',
    'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    'moon': '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    'save': '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
    'trash': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
    'align-left': '<line x1="21" x2="3" y1="6" y2="6"/><line x1="15" x2="3" y1="12" y2="12"/><line x1="17" x2="3" y1="18" y2="18"/>',
    'align-center': '<line x1="21" x2="3" y1="6" y2="6"/><line x1="17" x2="7" y1="12" y2="12"/><line x1="19" x2="5" y1="18" y2="18"/>',
    'align-right': '<line x1="21" x2="3" y1="6" y2="6"/><line x1="21" x2="9" y1="12" y2="12"/><line x1="21" x2="7" y1="18" y2="18"/>',
    'palette': '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
    'scissors': '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>',
    'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'clipboard': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    'check-all': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m8 12 3 3 5-6"/>',
  };

  function svgIcon(name, cls) {
    const body = ICONS[name] || '';
    const extra = cls ? ` class="${cls}"` : '';
    return `<svg${extra} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  // Exact menu items matching user's reference screenshot
  const FORMAT_GROUPS = [
    [
      { cmd: 'h1', label: '제목 1', shortcut: 'Ctrl+1', icon: 'h1' },
      { cmd: 'h2', label: '제목 2', shortcut: 'Ctrl+2', icon: 'h2' },
      { cmd: 'h3', label: '제목 3', shortcut: 'Ctrl+3', icon: 'h3' },
      { cmd: 'h4', label: '제목 4', shortcut: 'Ctrl+4', icon: 'h4' },
    ],
    [
      { cmd: 'bullet', label: '글머리 목록', icon: 'list' },
      { cmd: 'ordered', label: '번호 목록', icon: 'list-ordered' },
      { cmd: 'task', label: '체크박스', icon: 'list-checks' },
      { cmd: 'indent', label: '들여쓰기', shortcut: 'Ctrl+]', icon: 'indent' },
      { cmd: 'outdent', label: '내어쓰기', shortcut: 'Ctrl+[', icon: 'outdent' },
    ],
    [
      { cmd: 'bold', label: '굵게', shortcut: 'Ctrl+B', icon: 'bold' },
      { cmd: 'italic', label: '기울임', shortcut: 'Ctrl+I', icon: 'italic' },
      { cmd: 'strike', label: '취소선', shortcut: 'Ctrl+5', icon: 'strike' },
    ],
  ];

  const TEXT_COLOR_SWATCHES = [
    { color: '#111827', label: '검정' },
    { color: '#dc2626', label: '빨강' },
    { color: '#ea580c', label: '주황' },
    { color: '#ca8a04', label: '노랑' },
    { color: '#16a34a', label: '초록' },
    { color: '#2563eb', label: '파랑' },
    { color: '#7c3aed', label: '보라' },
    { color: '#64748b', label: '회색' },
  ];

  const HIGHLIGHT_COLOR_SWATCHES = [
    { color: '#fef08a', label: '노랑' },
    { color: '#bbf7d0', label: '연두' },
    { color: '#bae6fd', label: '하늘' },
    { color: '#fbcfe8', label: '분홍' },
    { color: '#fed7aa', label: '주황' },
    { color: '#ddd6fe', label: '보라' },
    { color: '#99f6e4', label: '민트' },
    { color: '#e2e8f0', label: '회색' },
  ];

  const CARD_BOX_PRESETS = [
    { id: 'beige', label: '베이지', bg: '#f3f0e0', border: '#d6d0b8', accent: '#b4a373', darkBg: '#1f1d17', darkBorder: '#474133' },
    { id: 'white', label: '흰색', bg: '#ffffff', border: '#cbd5e1', accent: '#64748b', darkBg: '#16161a', darkBorder: '#334155' },
    { id: 'blue', label: '파랑', bg: '#eff6ff', border: '#bfdbfe', accent: '#2563eb', darkBg: '#121d2f', darkBorder: '#27436e' },
    { id: 'green', label: '초록', bg: '#f0fdf4', border: '#bbf7d0', accent: '#16a34a', darkBg: '#102218', darkBorder: '#1f4a32' },
    { id: 'yellow', label: '노랑', bg: '#fefce8', border: '#fde68a', accent: '#ca8a04', darkBg: '#231e10', darkBorder: '#52441b' },
    { id: 'red', label: '빨강', bg: '#fef2f2', border: '#fecaca', accent: '#dc2626', darkBg: '#261416', darkBorder: '#5c282e' },
    { id: 'purple', label: '보라', bg: '#f5f3ff', border: '#ddd6fe', accent: '#7c3aed', darkBg: '#1c152b', darkBorder: '#3e2c63' },
  ];

  function deriveCardColors(bgHex) {
    const preset = CARD_BOX_PRESETS.find((p) => p.bg.toLowerCase() === String(bgHex || '').toLowerCase());
    if (preset) return preset;
    const rgb = parseCssColor(bgHex) || [243, 240, 224, 1];
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const borderRgb = hslToRgb(h, Math.min(0.65, s), Math.max(0.25, l - 0.14));
    const accentRgb = hslToRgb(h, Math.min(0.78, Math.max(s, 0.5)), Math.min(0.48, Math.max(0.32, l - 0.35)));
    const darkBgRgb = hslToRgb(h, Math.min(0.42, s), 0.12);
    const darkBorderRgb = hslToRgb(h, Math.min(0.45, s), 0.28);
    const hex = (arr) => '#' + arr.map((v) => v.toString(16).padStart(2, '0')).join('');
    return {
      id: 'custom',
      label: '직접 선택',
      bg: hex([rgb[0], rgb[1], rgb[2]]),
      border: hex(borderRgb),
      accent: hex(accentRgb),
      darkBg: hex(darkBgRgb),
      darkBorder: hex(darkBorderRgb),
    };
  }

  function buildDarkSurfaceForBg(bgRgb) {
    const chroma = (Math.max(bgRgb[0], bgRgb[1], bgRgb[2]) - Math.min(bgRgb[0], bgRgb[1], bgRgb[2])) / 255;
    if (chroma < 0.06) return { bg: '#16161a', border: '#334155' };
    const [h, s] = rgbToHsl(bgRgb[0], bgRgb[1], bgRgb[2]);
    const bgArr = hslToRgb(h, Math.min(0.42, Math.max(0.18, s)), 0.12);
    const bdArr = hslToRgb(h, Math.min(0.45, Math.max(0.18, s)), 0.28);
    const hex = (arr) => '#' + arr.map((v) => v.toString(16).padStart(2, '0')).join('');
    return { bg: hex(bgArr), border: hex(bdArr) };
  }

  // =========================================================================
  // Non-destructive WCAG Contrast Adapter for Dark Theme
  // Never mutates user's original inline colors/styles when saving or exporting.
  // =========================================================================
  const AUTO_ATTRS = ['data-yp-dark-fg', 'data-yp-dark-bg', 'data-yp-dark-border'];
  const AUTO_VARS = ['--yp-dark-fg', '--yp-dark-bg', '--yp-dark-border'];
  const BLOCK_TAGS = new Set([
    'DIV', 'P', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE',
    'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD',
    'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DETAILS', 'SUMMARY', 'FIGURE', 'FIGCAPTION'
  ]);
  const CANVAS_DARK_LUM = 0.0023;

  const colorParseCanvas = document.createElement('canvas');
  colorParseCanvas.width = 1;
  colorParseCanvas.height = 1;
  const colorParseCtx = colorParseCanvas.getContext('2d');
  const parsedColorCache = new Map();

  function parseCssColor(raw) {
    if (!raw) return null;
    const key = String(raw).trim().toLowerCase();
    if (!key || key === 'transparent' || key === 'inherit' || key === 'initial' || key === 'unset' || key === 'currentcolor' || key === 'none') {
      return null;
    }
    if (parsedColorCache.has(key)) return parsedColorCache.get(key);

    let result = null;
    const rgbaMatch = key.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/);
    if (rgbaMatch) {
      let a = 1;
      if (rgbaMatch[4] !== undefined) {
        a = rgbaMatch[4].endsWith('%') ? parseFloat(rgbaMatch[4]) / 100 : parseFloat(rgbaMatch[4]);
      }
      result = [
        Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[1])))),
        Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[2])))),
        Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[3])))),
        Math.max(0, Math.min(1, isNaN(a) ? 1 : a)),
      ];
    } else if (colorParseCtx) {
      try {
        colorParseCtx.clearRect(0, 0, 1, 1);
        colorParseCtx.fillStyle = 'rgba(0,0,0,0)';
        colorParseCtx.fillStyle = key;
        const normalized = colorParseCtx.fillStyle;
        if (normalized.startsWith('#') && normalized.length === 7) {
          result = [
            parseInt(normalized.slice(1, 3), 16),
            parseInt(normalized.slice(3, 5), 16),
            parseInt(normalized.slice(5, 7), 16),
            1,
          ];
        } else {
          const m = normalized.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/);
          if (m) {
            result = [
              Math.round(parseFloat(m[1])),
              Math.round(parseFloat(m[2])),
              Math.round(parseFloat(m[3])),
              m[4] !== undefined ? parseFloat(m[4]) : 1,
            ];
          }
        }
      } catch (_e) {}
    }
    if (parsedColorCache.size > 500) parsedColorCache.clear();
    parsedColorCache.set(key, result);
    return result;
  }

  function relLuminance(r, g, b) {
    const ch = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  }

  function contrastRatio(l1, l2) {
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    return [
      Math.round(hue2rgb(h + 1 / 3) * 255),
      Math.round(hue2rgb(h) * 255),
      Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
  }

  function adaptFgForDark(rgb) {
    const lum = relLuminance(rgb[0], rgb[1], rgb[2]);
    if (contrastRatio(lum, CANVAS_DARK_LUM) >= 4.5) return null;
    const chroma = (Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2])) / 255;
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    // Neutral black / charcoal / dark slate gray -> crisp light gray matching YPmd dark theme
    if (chroma < 0.16 || s < 0.14) {
      return lum >= 0.08 ? '#cbd5e1' : '#e2e8f0';
    }
    // Genuinely colored dark text (navy, dark red, dark green, dark purple, etc.) -> lift lightness preserving hue
    const nextS = Math.min(0.88, Math.max(s, 0.55));
    let nextL = Math.max(l, 0.45);
    let out = hslToRgb(h, nextS, nextL);
    let guard = 0;
    while (contrastRatio(relLuminance(out[0], out[1], out[2]), CANVAS_DARK_LUM) < 5.4 && nextL < 0.84 && guard < 30) {
      nextL += 0.02;
      out = hslToRgb(h, nextS, nextL);
      guard++;
    }
    return `rgb(${out[0]}, ${out[1]}, ${out[2]})`;
  }

  function adaptFgForLightSurface(rgb, bgLum) {
    const lum = relLuminance(rgb[0], rgb[1], rgb[2]);
    if (contrastRatio(lum, bgLum) >= 4.5) return null;
    return '#0f172a';
  }

  function stripAutoContrastAttrs(root) {
    if (!root) return;
    const selector = AUTO_ATTRS.map((a) => `[${a}]`).join(',');
    root.querySelectorAll(selector).forEach((el) => {
      AUTO_ATTRS.forEach((a) => el.removeAttribute(a));
      AUTO_VARS.forEach((v) => el.style.removeProperty(v));
      if (!el.getAttribute('style') || !el.getAttribute('style').trim()) {
        el.removeAttribute('style');
      }
    });
  }

  function syncCanvasContrast(canvas) {
    if (!canvas) return;
    stripAutoContrastAttrs(canvas);
    const elements = canvas.querySelectorAll('[style], font[color], [bgcolor]');
    if (!elements.length) return;

    // First pass: adapt opaque light block backgrounds (keep inline highlighter <span>/<mark> pastel!)
    const adaptedBgMap = new WeakMap();
    elements.forEach((el) => {
      if (!BLOCK_TAGS.has(el.tagName)) return;
      const rawBg = el.style.backgroundColor || el.getAttribute('bgcolor') || '';
      if (!rawBg) return;
      const parsed = parseCssColor(rawBg);
      if (!parsed || parsed[3] < 0.45) return;
      const bgLum = relLuminance(parsed[0], parsed[1], parsed[2]);
      if (bgLum > 0.45) {
        const preset = el.classList.contains('yp-card-box')
          ? CARD_BOX_PRESETS.find((p) => p.bg.toLowerCase() === (el.dataset.ypCardColor || '').toLowerCase())
          : null;
        const darkPair = preset
          ? { bg: preset.darkBg, border: preset.darkBorder }
          : (el.classList.contains('yp-card-box') || el.tagName === 'DIV')
            ? buildDarkSurfaceForBg(parsed)
            : {
                bg: (el.tagName === 'TH' || el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'H3' || el.tagName === 'H4') ? '#1e293b' : '#16161a',
                border: '#334155',
              };
        el.setAttribute('data-yp-dark-bg', '1');
        el.style.setProperty('--yp-dark-bg', darkPair.bg);
        adaptedBgMap.set(el, 0.015);

        const rawBorder = el.style.borderColor || el.style.borderLeftColor || '';
        if (rawBorder) {
          const bp = parseCssColor(rawBorder);
          if (bp && bp[3] >= 0.4 && relLuminance(bp[0], bp[1], bp[2]) > 0.35) {
            el.setAttribute('data-yp-dark-border', '1');
            el.style.setProperty('--yp-dark-border', darkPair.border);
          }
        }
      } else if (bgLum > 0.16 && parsed[3] >= 0.7) {
        adaptedBgMap.set(el, bgLum);
      }
    });

    const getEffectiveBgLum = (el) => {
      let cur = el;
      while (cur && cur !== canvas) {
        if (adaptedBgMap.has(cur)) return adaptedBgMap.get(cur);
        const rawBg = cur.style && cur.style.backgroundColor;
        if (rawBg) {
          const parsed = parseCssColor(rawBg);
          if (parsed && parsed[3] >= 0.55) {
            return relLuminance(parsed[0], parsed[1], parsed[2]);
          }
        }
        cur = cur.parentElement;
      }
      return CANVAS_DARK_LUM;
    };

    // Second pass: adapt foreground text color against effective background
    elements.forEach((el) => {
      const rawFg = (el.style && el.style.color) || (el.tagName === 'FONT' ? el.getAttribute('color') : '') || '';
      const hasInlineBg = el.style && el.style.backgroundColor && !BLOCK_TAGS.has(el.tagName);
      if (!rawFg && !hasInlineBg) return;

      const bgLum = getEffectiveBgLum(el);
      if (rawFg) {
        const parsed = parseCssColor(rawFg);
        if (!parsed) return;
        if (bgLum > 0.4) {
          const fg = adaptFgForLightSurface(parsed, bgLum);
          if (fg) {
            el.setAttribute('data-yp-dark-fg', '1');
            el.style.setProperty('--yp-dark-fg', fg);
          }
        } else {
          const fg = adaptFgForDark(parsed);
          if (fg) {
            el.setAttribute('data-yp-dark-fg', '1');
            el.style.setProperty('--yp-dark-fg', fg);
          }
        }
      } else if (hasInlineBg && bgLum > 0.4) {
        el.setAttribute('data-yp-dark-fg', '1');
        el.style.setProperty('--yp-dark-fg', '#0f172a');
      }
    });
  }

  // =========================================================================
  // Theme Management (shared across Group List, Memo, List)
  // =========================================================================
  const themeListeners = new Set();

  function getTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_e) {}
    return 'light';
  }

  function applyThemeToDOM(theme) {
    document.querySelectorAll('.yp-editor-dialog, .yp-submodal-overlay, .yp-lightbox-dialog').forEach((el) => {
      el.setAttribute('data-yp-theme', theme);
      const canvasEl = el.querySelector('[data-yp-canvas]');
      if (canvasEl) {
        syncCanvasContrast(canvasEl);
      }
    });
    document.querySelectorAll('[data-yp-theme-toggle]').forEach((btn) => {
      const isDark = theme === 'dark';
      btn.innerHTML = svgIcon(isDark ? 'sun' : 'moon');
      btn.title = isDark ? '라이트 테마로' : '다크 테마로';
      btn.setAttribute('aria-label', btn.title);
    });
  }

  function setTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (_e) {}
    applyThemeToDOM(next);
    themeListeners.forEach((fn) => {
      try { fn(next); } catch (_e) {}
    });
    return next;
  }

  function toggleTheme() {
    return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
  }

  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) {
      applyThemeToDOM(getTheme());
    }
  });

  // =========================================================================
  // File Save Utility (Tauri native dialog -> browser download fallback)
  // =========================================================================
  async function saveTextFile(filename, content, mimeType, filterName, ext) {
    const safeName = String(filename || 'document').replace(/[\\/:*?"<>|]/g, '_');
    if (typeof window.__PMBOK_SAVE_FILE__ === 'function') {
      try {
        const res = await window.__PMBOK_SAVE_FILE__(safeName, content, filterName, [ext]);
        if (res && !res.ok && !res.canceled && res.error) {
          return { ok: false, error: res.error };
        }
        return { ok: true, canceled: Boolean(res && res.canceled) };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }
    try {
      const blob = new Blob([content], { type: mimeType + ';charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildStandaloneHtml(title, bodyHtml) {
    const safeTitle = escapeHtml(title || '문서');
    return `<!doctype html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 36px 20px 64px;
    background: #f8fafc;
    color: #0f172a;
    font-family: "Malgun Gothic", "Noto Sans KR", "Apple SD Gothic Neo", "Segoe UI", -apple-system, sans-serif;
    line-height: 1.7;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  .doc {
    max-width: 880px;
    margin: 0 auto;
    padding: 36px 44px 48px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
  }
  .doc-title {
    margin: 0 0 20px;
    padding-bottom: 12px;
    border-bottom: 2px solid #cbd5e1;
    font-size: 1.85em;
    font-weight: 700;
    line-height: 1.3;
    color: #0f172a;
  }
  .doc-body h1, .doc-body h2, .doc-body h3, .doc-body h4 {
    font-weight: 700; line-height: 1.32; margin: 1.25em 0 0.5em; color: #0f172a;
  }
  .doc-body h1 { font-size: 1.65em; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 0.2em; }
  .doc-body h2 { font-size: 1.35em; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.16em; }
  .doc-body h3 { font-size: 1.15em; }
  .doc-body h4 { font-size: 1.02em; }
  .doc-body b, .doc-body strong { font-weight: 700; }
  .doc-body p { margin: 0.45em 0; }
  .doc-body a { color: #2563eb; text-decoration: underline; text-underline-offset: 2px; }
  .doc-body ul, .doc-body ol { padding-left: 1.6em; margin: 0.5em 0; }
  .doc-body li { margin: 0.22em 0; }
  .doc-body blockquote {
    margin: 0.8em 0; padding: 0.45em 1em;
    border-left: 3.5px solid #cbd5e1; background: #f8fafc; color: #475569;
  }
  .doc-body code {
    font-family: "Cascadia Code", "D2Coding", "Consolas", monospace;
    font-size: 0.89em; background: #f1f5f9; padding: 0.12em 0.34em; border-radius: 4px;
  }
  .doc-body pre {
    background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px 14px; overflow-x: auto;
  }
  .doc-body pre code { background: transparent; padding: 0; }
  .doc-body table { border-collapse: collapse; width: 100%; margin: 0.9em 0; }
  .doc-body th, .doc-body td { border: 1px solid #cbd5e1; padding: 7px 10px; vertical-align: top; }
  .doc-body th { background: #f1f5f9; font-weight: 600; }
  .doc-body tr:nth-child(even) td { background: #f8fafc; }
  .doc-body img { max-width: 100%; height: auto; border-radius: 6px; border: 1px solid #e2e8f0; cursor: zoom-in; margin: 10px 0; }
  .doc-body .task-list-item { display: flex; align-items: flex-start; gap: 8px; margin: 0.3em 0; }
  .doc-body .task-list-item input[type="checkbox"] { width: 16px; height: 16px; margin-top: 5px; accent-color: #2563eb; }
  .doc-body .task-list-item input[type="checkbox"]:checked + .task-text { color: #64748b; text-decoration: line-through; }
  .doc-body .memo-checkbox { width: 16px; height: 16px; accent-color: #2563eb; vertical-align: middle; margin-right: 8px; }
  .doc-body *:has(> .memo-checkbox:checked) { color: #64748b; text-decoration: line-through; }
  .doc-body .yp-card-box { border-radius: 6px; padding: 12px 16px; margin: 12px 0; break-inside: avoid; }
  .doc-body .yp-card-box > :first-child { margin-top: 0; }
  .doc-body .yp-card-box > :last-child { margin-bottom: 0; }
  .doc-body .yp-card-title { font-weight: 700; font-size: 1.04em; margin: 0 0 6px; }
  @media print {
    body { background: #fff; padding: 0; }
    .doc { border: 0; box-shadow: none; padding: 0; max-width: none; }
  }
</style>
</head>
<body>
<article class="doc">
  <h1 class="doc-title">${safeTitle}</h1>
  <div class="doc-body">${bodyHtml || ''}</div>
</article>
<div id="standaloneLightbox" style="position:fixed;inset:0;background:rgba(0,0,0,0.9);display:none;align-items:center;justify-content:center;z-index:99999;overflow:hidden;">
  <img id="standaloneLightboxImg" src="" alt="확대 이미지" style="max-width:none;max-height:none;border-radius:4px;cursor:grab;user-select:none;transform-origin:center;">
</div>
<script>
(function(){
  var ov=document.getElementById('standaloneLightbox'),im=document.getElementById('standaloneLightboxImg');
  var s=1,x=0,y=0,d=false,sx=0,sy=0;
  function upd(){im.style.transform='translate('+x+'px,'+y+'px) scale('+s+')';}
  document.addEventListener('click',function(e){
    if(e.target&&e.target.tagName==='IMG'&&e.target!==im){s=1;x=0;y=0;upd();im.src=e.target.src;ov.style.display='flex';}
  });
  ov.addEventListener('click',function(e){if(e.target===ov)ov.style.display='none';});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')ov.style.display='none';});
  ov.addEventListener('wheel',function(e){if(ov.style.display!=='flex')return;e.preventDefault();s=Math.min(10,Math.max(0.1,s*(e.deltaY>0?0.85:1.15)));upd();},{passive:false});
  im.addEventListener('mousedown',function(e){e.preventDefault();d=true;sx=e.clientX-x;sy=e.clientY-y;});
  window.addEventListener('mousemove',function(e){if(!d)return;x=e.clientX-sx;y=e.clientY-sy;upd();});
  window.addEventListener('mouseup',function(){d=false;});
})();
<\/script>
</body>
</html>`;
  }

  // =========================================================================
  // Shared Lightbox Dialog
  // =========================================================================
  let lbDialog = null;
  let lbState = { zoom: 1, x: 0, y: 0, active: false, startX: 0, startY: 0, lastDist: 0 };

  function ensureLightbox() {
    if (lbDialog) return lbDialog;
    lbDialog = document.createElement('dialog');
    lbDialog.className = 'yp-lightbox-dialog';
    lbDialog.setAttribute('data-yp-theme', getTheme());
    lbDialog.innerHTML = `
      <div class="yp-lb-shell">
        <header class="yp-lb-head">
          <h3>이미지 미리보기</h3>
          <div class="yp-lb-controls">
            <span class="yp-lb-zoom" data-lb-zoom>100%</span>
            <button type="button" class="yp-lb-close" data-lb-close title="닫기" aria-label="닫기">${svgIcon('x')}</button>
          </div>
        </header>
        <div class="yp-lb-stage" data-lb-stage>
          <img data-lb-img alt="확대 이미지" draggable="false">
        </div>
      </div>`;
    document.body.appendChild(lbDialog);

    const stage = lbDialog.querySelector('[data-lb-stage]');
    const img = lbDialog.querySelector('[data-lb-img]');
    const zoomEl = lbDialog.querySelector('[data-lb-zoom]');

    const update = () => {
      zoomEl.textContent = `${Math.round(lbState.zoom * 100)}%`;
      img.style.transform = `translate(${lbState.x}px, ${lbState.y}px) scale(${lbState.zoom})`;
    };

    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.86 : 1.16;
      lbState.zoom = Math.min(10, Math.max(0.1, lbState.zoom * factor));
      update();
    }, { passive: false });

    const startPan = (ex, ey) => {
      lbState.active = true;
      lbState.startX = ex - lbState.x;
      lbState.startY = ey - lbState.y;
    };
    const movePan = (ex, ey) => {
      if (!lbState.active) return;
      lbState.x = ex - lbState.startX;
      lbState.y = ey - lbState.startY;
      update();
    };
    const endPan = () => { lbState.active = false; };

    stage.addEventListener('mousedown', (e) => {
      if (e.target === stage) {
        lbDialog.close();
        return;
      }
      e.preventDefault();
      startPan(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', (e) => movePan(e.clientX, e.clientY));
    window.addEventListener('mouseup', endPan);

    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        lbState.lastDist = Math.hypot(
          e.touches[0].pageX - e.touches[1].pageX,
          e.touches[0].pageY - e.touches[1].pageY
        );
      } else if (e.touches.length === 1) {
        startPan(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: true });
    stage.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length === 2) {
        const d = Math.hypot(
          e.touches[0].pageX - e.touches[1].pageX,
          e.touches[0].pageY - e.touches[1].pageY
        );
        if (lbState.lastDist > 0) {
          lbState.zoom = Math.min(10, Math.max(0.1, lbState.zoom * (d / lbState.lastDist)));
          update();
        }
        lbState.lastDist = d;
      } else if (e.touches.length === 1) {
        movePan(e.touches[0].clientX, e.touches[0].clientY);
      }
    }, { passive: false });
    stage.addEventListener('touchend', endPan);

    lbDialog.querySelector('[data-lb-close]').addEventListener('click', () => lbDialog.close());
    lbDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      lbDialog.close();
    });
    lbDialog.addEventListener('close', () => {
      img.removeAttribute('src');
    });
    lbDialog._ypUpdate = update;
    return lbDialog;
  }

  function openLightbox(src) {
    if (!src) return;
    const dlg = ensureLightbox();
    dlg.setAttribute('data-yp-theme', getTheme());
    lbState = { zoom: 1, x: 0, y: 0, active: false, startX: 0, startY: 0, lastDist: 0 };
    const img = dlg.querySelector('[data-lb-img]');
    img.src = src;
    img.onload = () => {
      const vw = window.innerWidth * 0.9;
      const vh = (window.innerHeight - 60) * 0.9;
      if (img.naturalWidth > vw || img.naturalHeight > vh) {
        lbState.zoom = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
      } else {
        lbState.zoom = 1;
      }
      dlg._ypUpdate();
    };
    dlg._ypUpdate();
    if (!dlg.open) dlg.showModal();
  }

  // =========================================================================
  // Image file -> resized data URL (keeps PNG transparency when PNG)
  // =========================================================================
  function readImageFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('이미지 읽기 실패'));
      reader.onload = () => {
        const rawUrl = reader.result;
        // Keep animated GIF as-is
        if (file.type === 'image/gif') {
          resolve(rawUrl);
          return;
        }
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          const MAX = 1400;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w <= MAX && h <= MAX && file.size < 450 * 1024) {
            resolve(rawUrl);
            return;
          }
          if (w > h) {
            if (w > MAX) { h = Math.round(h * (MAX / w)); w = MAX; }
          } else if (h > MAX) {
            w = Math.round(w * (MAX / h)); h = MAX;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          if (file.type === 'image/png' || file.type === 'image/webp') {
            resolve(canvas.toDataURL('image/png'));
          } else {
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // Sub-modals: Link Insert/Edit & Table Insert/Edit
  // =========================================================================
  function openLinkModal(opts) {
    const host = opts.host || document.body;
    const overlay = document.createElement('div');
    overlay.className = 'yp-submodal-overlay';
    overlay.setAttribute('data-yp-theme', getTheme());
    const isEdit = Boolean(opts.isEdit);
    overlay.innerHTML = `
      <div class="yp-submodal-card" role="dialog" aria-modal="true" aria-label="${isEdit ? '링크 편집' : '링크 넣기'}">
        <div class="yp-submodal-head">
          <h3>${isEdit ? '링크 편집' : '링크 넣기'}</h3>
          <button type="button" class="yp-tb-btn is-icon" data-close title="닫기" aria-label="닫기">${svgIcon('x')}</button>
        </div>
        <div class="yp-submodal-body">
          <div class="yp-field">
            <label for="yp-link-url">URL</label>
            <input id="yp-link-url" class="yp-input" type="text" placeholder="https://example.com" autocomplete="off">
          </div>
          <div class="yp-field">
            <label for="yp-link-label">표시 텍스트</label>
            <input id="yp-link-label" class="yp-input" type="text" placeholder="링크 텍스트 (비워두면 URL 표시)" autocomplete="off">
          </div>
        </div>
        <div class="yp-submodal-foot">
          ${isEdit ? '<button type="button" class="yp-btn" data-unlink>링크 제거</button>' : ''}
          <button type="button" class="yp-btn is-primary" data-apply>${isEdit ? '적용' : '삽입'}</button>
        </div>
      </div>`;
    host.appendChild(overlay);

    const urlInput = overlay.querySelector('#yp-link-url');
    const labelInput = overlay.querySelector('#yp-link-label');
    urlInput.value = opts.url || 'https://';
    labelInput.value = opts.label || '';

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.remove();
      if (opts.onClose) opts.onClose();
    };
    const submit = () => {
      let url = urlInput.value.trim();
      if (!url || url === 'https://') {
        urlInput.focus();
        return;
      }
      if (!/^(https?:|mailto:|tel:|#|\/)/i.test(url)) {
        url = 'https://' + url;
      }
      const label = labelInput.value.trim() || url;
      close();
      opts.onApply(url, label);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Enter' && (e.target === urlInput || e.target === labelInput)) {
        e.preventDefault();
        submit();
      }
    };

    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.querySelector('[data-apply]').addEventListener('click', submit);
    const unlinkBtn = overlay.querySelector('[data-unlink]');
    if (unlinkBtn) {
      unlinkBtn.addEventListener('click', () => {
        close();
        if (opts.onUnlink) opts.onUnlink();
      });
    }
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
    setTimeout(() => {
      urlInput.focus();
      urlInput.select();
    }, 0);
  }

  function parseTableElement(tableEl) {
    const headers = [];
    const aligns = [];
    const rows = [];

    const headRow = tableEl.querySelector('thead tr') || tableEl.querySelector('tr');
    if (headRow) {
      Array.from(headRow.children).forEach((cell, idx) => {
        headers.push((cell.textContent || '').trim() || `열 ${idx + 1}`);
        const align = cell.style.textAlign || cell.getAttribute('align') || 'left';
        aligns.push(['left', 'center', 'right'].includes(align) ? align : 'left');
      });
    }
    const bodyRows = tableEl.querySelector('thead')
      ? Array.from(tableEl.querySelectorAll('tbody tr'))
      : Array.from(tableEl.querySelectorAll('tr')).slice(1);
    bodyRows.forEach((tr) => {
      const r = [];
      for (let c = 0; c < headers.length; c++) {
        const cell = tr.children[c];
        r.push(cell ? (cell.textContent || '').trim() : '');
      }
      rows.push(r);
    });
    if (headers.length === 0) {
      headers.push('열 1', '열 2', '열 3');
      aligns.push('left', 'left', 'left');
    }
    if (rows.length === 0) {
      rows.push(new Array(headers.length).fill(''));
    }
    return { headers, aligns, rows };
  }

  function buildTableHtml(data) {
    const ths = data.headers
      .map((h, i) => {
        const al = data.aligns[i] || 'left';
        return `<th style="text-align:${al};">${escapeHtml(h)}</th>`;
      })
      .join('');
    const trs = data.rows
      .map((row) => {
        const tds = data.headers
          .map((_, i) => {
            const al = data.aligns[i] || 'left';
            const val = escapeHtml(row[i] || '');
            return `<td style="text-align:${al};">${val || '<br>'}</td>`;
          })
          .join('');
        return `<tr>${tds}</tr>`;
      })
      .join('');
    return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
  }

  function openTableModal(opts) {
    const host = opts.host || document.body;
    const isEdit = Boolean(opts.isEdit);
    const data = opts.initial
      ? {
          headers: opts.initial.headers.slice(),
          aligns: opts.initial.aligns.slice(),
          rows: opts.initial.rows.map((r) => r.slice()),
        }
      : {
          headers: ['열 1', '열 2', '열 3'],
          aligns: ['left', 'left', 'left'],
          rows: [
            ['', '', ''],
            ['', '', ''],
          ],
        };

    const overlay = document.createElement('div');
    overlay.className = 'yp-submodal-overlay';
    overlay.setAttribute('data-yp-theme', getTheme());
    overlay.innerHTML = `
      <div class="yp-submodal-card is-wide" role="dialog" aria-modal="true" aria-label="${isEdit ? '표 편집' : '새 표 삽입'}">
        <div class="yp-submodal-head">
          <h3>${isEdit ? '표 편집' : '새 표 삽입'}</h3>
          <button type="button" class="yp-tb-btn is-icon" data-close title="닫기" aria-label="닫기">${svgIcon('x')}</button>
        </div>
        <div class="yp-submodal-body">
          <div class="yp-table-actions">
            <button type="button" class="yp-btn" data-add-col>${svgIcon('plus')}<span>열 추가</span></button>
            <button type="button" class="yp-btn" data-add-row>${svgIcon('plus')}<span>행 추가</span></button>
          </div>
          <div class="yp-table-scroll">
            <table class="yp-table-grid" data-grid></table>
          </div>
        </div>
        <div class="yp-submodal-foot">
          <button type="button" class="yp-btn is-primary" data-apply>${isEdit ? '적용' : '삽입'}</button>
        </div>
      </div>`;
    host.appendChild(overlay);

    const grid = overlay.querySelector('[data-grid]');

    const renderGrid = () => {
      const theadHtml = data.headers
        .map((h, c) => {
          const al = data.aligns[c] || 'left';
          const alIcon = al === 'center' ? 'align-center' : al === 'right' ? 'align-right' : 'align-left';
          return `<th>
            <div class="yp-col-tools">
              <button type="button" data-align="${c}" title="정렬: ${al}">${svgIcon(alIcon)}</button>
              <span>열 ${c + 1}</span>
              <button type="button" class="is-del" style="margin-left:auto;" data-del-col="${c}" title="열 삭제">${svgIcon('trash')}</button>
            </div>
            <input type="text" data-hdr="${c}" value="${escapeHtml(h)}">
          </th>`;
        })
        .join('');

      const tbodyHtml = data.rows
        .map((row, r) => {
          const tds = data.headers
            .map((_, c) => `<td><input type="text" data-cell="${r}:${c}" value="${escapeHtml(row[c] || '')}"></td>`)
            .join('');
          return `<tr>${tds}<td class="yp-row-del-col"><button type="button" class="yp-tb-btn is-icon is-danger" data-del-row="${r}" title="행 삭제">${svgIcon('trash')}</button></td></tr>`;
        })
        .join('');

      grid.innerHTML = `<thead><tr>${theadHtml}<th class="yp-row-del-col"></th></tr></thead><tbody>${tbodyHtml}</tbody>`;
    };

    renderGrid();

    grid.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.hdr !== undefined) {
        data.headers[Number(t.dataset.hdr)] = t.value;
      } else if (t.dataset.cell !== undefined) {
        const [r, c] = t.dataset.cell.split(':').map(Number);
        data.rows[r][c] = t.value;
      }
    });

    grid.addEventListener('click', (e) => {
      const alignBtn = e.target.closest('[data-align]');
      if (alignBtn) {
        const c = Number(alignBtn.dataset.align);
        const order = ['left', 'center', 'right'];
        data.aligns[c] = order[(order.indexOf(data.aligns[c] || 'left') + 1) % order.length];
        renderGrid();
        return;
      }
      const delCol = e.target.closest('[data-del-col]');
      if (delCol) {
        if (data.headers.length <= 1) return;
        const c = Number(delCol.dataset.delCol);
        data.headers.splice(c, 1);
        data.aligns.splice(c, 1);
        data.rows.forEach((r) => r.splice(c, 1));
        renderGrid();
        return;
      }
      const delRow = e.target.closest('[data-del-row]');
      if (delRow) {
        const r = Number(delRow.dataset.delRow);
        data.rows.splice(r, 1);
        renderGrid();
      }
    });

    overlay.querySelector('[data-add-col]').addEventListener('click', () => {
      data.headers.push(`열 ${data.headers.length + 1}`);
      data.aligns.push('left');
      data.rows.forEach((r) => r.push(''));
      renderGrid();
    });
    overlay.querySelector('[data-add-row]').addEventListener('click', () => {
      data.rows.push(new Array(data.headers.length).fill(''));
      renderGrid();
    });

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.remove();
      if (opts.onClose) opts.onClose();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.querySelector('[data-apply]').addEventListener('click', () => {
      close();
      opts.onApply(data);
    });
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
  }

  function applyCardBoxStyles(el, bgColor, hasAccentBar) {
    const palette = deriveCardColors(bgColor);
    el.classList.add('yp-card-box');
    el.setAttribute('data-yp-card-color', palette.bg);
    el.setAttribute('data-yp-card-accent', hasAccentBar ? '1' : '0');
    el.style.backgroundColor = palette.bg;
    el.style.borderRadius = '6px';
    el.style.padding = '12px 16px';
    el.style.margin = '12px 0';
    if (hasAccentBar) {
      el.style.border = `1px solid ${palette.border}`;
      el.style.borderLeft = `4px solid ${palette.accent}`;
    } else {
      el.style.border = `1px solid ${palette.border}`;
      el.style.borderLeft = `1px solid ${palette.border}`;
    }
  }

  function openCardBoxModal(opts) {
    const host = opts.host || document.body;
    const isEdit = Boolean(opts.isEdit);
    let selectedBg = opts.bgColor || CARD_BOX_PRESETS[0].bg;
    let hasAccentBar = Boolean(opts.hasAccentBar);
    const initialTitle = opts.title || '';

    const overlay = document.createElement('div');
    overlay.className = 'yp-submodal-overlay';
    overlay.setAttribute('data-yp-theme', getTheme());

    const swatchesHtml = CARD_BOX_PRESETS.map(
      (p) => `<button type="button" class="yp-card-swatch" data-bg="${p.bg}" style="background:${p.bg};border-color:${p.border};" title="${p.label}" aria-label="배경색 ${p.label}"></button>`
    ).join('');

    overlay.innerHTML = `
      <div class="yp-submodal-card" role="dialog" aria-modal="true" aria-label="${isEdit ? '카드 박스 편집' : '카드 박스 삽입'}">
        <div class="yp-submodal-head">
          <h3>${isEdit ? '카드 박스 편집' : '카드 박스 삽입'}</h3>
          <button type="button" class="yp-tb-btn is-icon" data-close title="닫기" aria-label="닫기">${svgIcon('x')}</button>
        </div>
        <div class="yp-submodal-body">
          <div class="yp-field">
            <label for="yp-card-title-input">제목 (선택)</label>
            <input id="yp-card-title-input" class="yp-input" type="text" placeholder="예: 1. 핵심 주제 (비워두면 본문만 표시)" autocomplete="off">
          </div>
          <div class="yp-field">
            <label>배경 색상</label>
            <div class="yp-card-swatches">
              ${swatchesHtml}
              <button type="button" class="yp-card-swatch is-custom" data-custom-btn title="직접 색상 선택" aria-label="직접 색상 선택">${svgIcon('palette')}</button>
              <input type="color" data-custom-input value="${escapeHtml(selectedBg)}" style="position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;" tabindex="-1" aria-hidden="true">
            </div>
          </div>
          <div class="yp-field">
            <label>테두리 스타일</label>
            <div class="yp-card-style-row">
              <button type="button" class="yp-card-style-btn" data-accent="0">기본 박스</button>
              <button type="button" class="yp-card-style-btn" data-accent="1">좌측 강조선</button>
            </div>
          </div>
          <div class="yp-field">
            <label>미리보기</label>
            <div class="yp-card-preview-wrap">
              <div class="yp-card-preview" data-preview>
                <div class="yp-card-preview-title" data-preview-title></div>
                <div>카드 박스 안에 본문을 작성할 수 있습니다.</div>
              </div>
            </div>
          </div>
        </div>
        <div class="yp-submodal-foot">
          ${isEdit ? '<button type="button" class="yp-btn" data-unwrap>박스 해제</button>' : ''}
          <button type="button" class="yp-btn is-primary" data-apply>${isEdit ? '적용' : '삽입'}</button>
        </div>
      </div>`;
    host.appendChild(overlay);

    const titleInput = overlay.querySelector('#yp-card-title-input');
    const customBtn = overlay.querySelector('[data-custom-btn]');
    const customInput = overlay.querySelector('[data-custom-input]');
    const preview = overlay.querySelector('[data-preview]');
    const previewTitle = overlay.querySelector('[data-preview-title]');
    titleInput.value = initialTitle;

    const updateUI = () => {
      const palette = deriveCardColors(selectedBg);
      const isDark = getTheme() === 'dark';
      const isPreset = CARD_BOX_PRESETS.some((p) => p.bg.toLowerCase() === selectedBg.toLowerCase());
      overlay.querySelectorAll('[data-bg]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.bg.toLowerCase() === selectedBg.toLowerCase());
      });
      customBtn.classList.toggle('is-selected', !isPreset);
      if (!isPreset) {
        customBtn.style.backgroundColor = selectedBg;
      } else {
        customBtn.style.backgroundColor = '';
      }
      overlay.querySelectorAll('[data-accent]').forEach((btn) => {
        btn.classList.toggle('is-selected', (btn.dataset.accent === '1') === hasAccentBar);
      });
      preview.style.backgroundColor = isDark ? palette.darkBg : palette.bg;
      preview.style.color = isDark ? '#e2e8f0' : '#1e293b';
      preview.style.border = `1px solid ${isDark ? palette.darkBorder : palette.border}`;
      if (hasAccentBar) {
        preview.style.borderLeft = `4px solid ${palette.accent}`;
      }
      const tVal = titleInput.value.trim();
      previewTitle.textContent = tVal;
      previewTitle.style.display = tVal ? 'block' : 'none';
    };

    updateUI();

    overlay.querySelectorAll('[data-bg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedBg = btn.dataset.bg;
        customInput.value = selectedBg;
        updateUI();
      });
    });
    customBtn.addEventListener('click', () => customInput.click());
    customInput.addEventListener('input', () => {
      selectedBg = customInput.value;
      updateUI();
    });
    overlay.querySelectorAll('[data-accent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hasAccentBar = btn.dataset.accent === '1';
        updateUI();
      });
    });
    titleInput.addEventListener('input', updateUI);

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (overlay.parentNode) overlay.remove();
      if (opts.onClose) opts.onClose();
    };
    const submit = () => {
      const payload = {
        title: titleInput.value.trim(),
        bgColor: selectedBg,
        hasAccentBar,
      };
      close();
      opts.onApply(payload);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Enter' && e.target === titleInput) {
        e.preventDefault();
        submit();
      }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.querySelector('[data-apply]').addEventListener('click', submit);
    const unwrapBtn = overlay.querySelector('[data-unwrap]');
    if (unwrapBtn && opts.onUnwrap) {
      unwrapBtn.addEventListener('click', () => {
        close();
        opts.onUnwrap();
      });
    }
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
    setTimeout(() => titleInput.focus(), 0);
  }

  // =========================================================================
  // Main Unified Editor Instance Factory
  // =========================================================================
  function createEditor(config) {
    const opts = Object.assign(
      {
        placeholder: '내용을 입력하세요.',
        showGroupSelect: false,
        showDeleteButton: false,
        saveButtonLabel: '저장',
        onSave: null,      // ({ title, groupId, html, close }) => void
        onClose: null,     // () => void
        onDelete: null,    // () => void
        onPdfExport: null, // ({ title, html }) => void
        statusLabel: '편집기',
      },
      config || {}
    );

    const dialog = document.createElement('dialog');
    dialog.className = 'yp-editor-dialog';
    dialog.setAttribute('data-yp-theme', getTheme());

    const formatMenuHtml = FORMAT_GROUPS.map((group, gi) => {
      const sep = gi > 0 ? '<hr class="yp-format-sep" aria-hidden="true">' : '';
      const items = group
        .map(
          (item) => `<button type="button" class="yp-format-item" data-yp-cmd="${item.cmd}">
            ${svgIcon(item.icon)}
            <span class="yp-format-item-label">${item.label}</span>
            ${item.shortcut ? `<span class="yp-format-item-shortcut">${item.shortcut}</span>` : ''}
          </button>`
        )
        .join('');
      return sep + items;
    }).join('');

    dialog.innerHTML = `
      <div class="yp-editor-shell">
        <header class="yp-editor-header">
          <div class="yp-editor-title-wrap">
            <input type="text" class="yp-editor-title-input" data-yp-title placeholder="문서 제목을 입력하세요" autocomplete="off">
            ${opts.showGroupSelect ? '<select class="yp-editor-group-select" data-yp-group title="소속 그룹" aria-label="소속 그룹"></select>' : ''}
          </div>
          <div class="yp-editor-header-actions">
            ${opts.showDeleteButton ? `<button type="button" class="yp-tb-btn is-icon is-danger" data-yp-delete title="삭제" aria-label="삭제">${svgIcon('trash')}</button>` : ''}
            <button type="button" class="yp-tb-btn is-primary" data-yp-save>${svgIcon('save')}<span>${escapeHtml(opts.saveButtonLabel)}</span></button>
            <button type="button" class="yp-tb-btn is-icon is-muted" data-yp-close title="닫기 (Esc)" aria-label="닫기">${svgIcon('x')}</button>
          </div>
        </header>

        <div class="yp-editor-toolbar" role="toolbar" aria-label="서식 도구 모음">
          <div class="yp-format-wrap">
            <button type="button" class="yp-tb-btn is-aa" data-yp-aa-btn aria-haspopup="menu" aria-expanded="false" title="서식">
              <span class="yp-aa-label">A<small>A</small></span>
              ${svgIcon('chevron-down', 'yp-aa-chevron')}
            </button>
            <div class="yp-format-menu" data-yp-aa-menu role="menu" hidden>${formatMenuHtml}</div>
          </div>
          <button type="button" class="yp-tb-btn is-icon" data-yp-link title="링크 넣기 (Ctrl+K)" aria-label="링크 넣기">${svgIcon('link')}</button>
          <button type="button" class="yp-tb-btn is-icon" data-yp-image title="이미지 삽입" aria-label="이미지 삽입">${svgIcon('image-plus')}</button>
          <button type="button" class="yp-tb-btn is-icon" data-yp-table title="표 삽입/편집" aria-label="표 삽입/편집">${svgIcon('table')}</button>
          <button type="button" class="yp-tb-btn is-icon" data-yp-card title="카드 박스 삽입/편집" aria-label="카드 박스 삽입/편집">${svgIcon('card-box')}</button>
          <span class="yp-tb-sep" role="separator" aria-orientation="vertical"></span>
          <button type="button" class="yp-tb-btn" data-yp-html title="HTML로 내보내기">${svgIcon('file-code')}<span>HTML</span></button>
          <button type="button" class="yp-tb-btn" data-yp-pdf title="PDF로 내보내기">${svgIcon('file-output')}<span>PDF</span></button>
          <span class="yp-tb-spacer"></span>
          <button type="button" class="yp-tb-btn is-icon is-muted" data-yp-theme-toggle title="다크 테마로" aria-label="테마 전환">${svgIcon(getTheme() === 'dark' ? 'sun' : 'moon')}</button>
          <input type="file" data-yp-image-input accept="image/*" multiple style="display:none;">
        </div>

        <div class="yp-editor-canvas-wrap" data-yp-canvas-wrap>
          <div class="yp-editor-canvas" data-yp-canvas contenteditable="true" spellcheck="false" data-placeholder="${escapeHtml(opts.placeholder)}"></div>
        </div>

        <footer class="yp-editor-statusbar">
          <div class="yp-editor-status-left">
            <span data-yp-status-label>${escapeHtml(opts.statusLabel)}</span>
            <span data-yp-status-msg></span>
          </div>
          <div class="yp-editor-status-right">
            <span data-yp-stats>0자</span>
          </div>
        </footer>
      </div>
      <div class="yp-context-menu" data-yp-ctx-menu role="menu" aria-label="편집 메뉴" hidden>
        <div class="yp-ctx-color-section">
          <div class="yp-ctx-section-head">
            <span>글자 색상</span>
            <button type="button" class="yp-ctx-reset-btn" data-yp-ctx-color-reset title="기본 색상으로 되돌리기">기본색</button>
          </div>
          <div class="yp-ctx-swatches">
            ${TEXT_COLOR_SWATCHES.map(
              (s) => `<button type="button" class="yp-ctx-swatch" data-yp-ctx-color="${s.color}" style="background:${s.color};" title="${s.label}" aria-label="글자 색상 ${s.label}"></button>`
            ).join('')}
            <button type="button" class="yp-ctx-swatch is-custom" data-yp-ctx-color-custom title="직접 색상 선택" aria-label="직접 색상 선택">${svgIcon('palette')}</button>
          </div>
          <input type="color" data-yp-ctx-color-input value="#2563eb" style="position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;" tabindex="-1" aria-hidden="true">
        </div>
        <div class="yp-ctx-color-section">
          <div class="yp-ctx-section-head">
            <span>배경색 (형광펜)</span>
            <button type="button" class="yp-ctx-reset-btn" data-yp-ctx-bg-reset title="형광펜 제거">없음</button>
          </div>
          <div class="yp-ctx-swatches">
            ${HIGHLIGHT_COLOR_SWATCHES.map(
              (s) => `<button type="button" class="yp-ctx-swatch" data-yp-ctx-bg="${s.color}" style="background:${s.color};" title="형광펜 ${s.label}" aria-label="배경색 ${s.label}"></button>`
            ).join('')}
            <button type="button" class="yp-ctx-swatch is-custom" data-yp-ctx-bg-custom title="직접 배경색 선택" aria-label="직접 배경색 선택">${svgIcon('palette')}</button>
          </div>
          <input type="color" data-yp-ctx-bg-input value="#fef08a" style="position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;" tabindex="-1" aria-hidden="true">
        </div>
        <hr class="yp-format-sep" aria-hidden="true">
        <div class="yp-ctx-quick-row" role="group" aria-label="빠른 서식">
          <button type="button" class="yp-ctx-quick-btn" data-yp-ctx-fmt="bold" title="굵게 (Ctrl+B)">${svgIcon('bold')}<span>굵게</span></button>
          <button type="button" class="yp-ctx-quick-btn" data-yp-ctx-fmt="italic" title="기울임 (Ctrl+I)">${svgIcon('italic')}<span>기울임</span></button>
          <button type="button" class="yp-ctx-quick-btn" data-yp-ctx-fmt="strike" title="취소선 (Ctrl+5)">${svgIcon('strike')}<span>취소선</span></button>
        </div>
        <hr class="yp-format-sep" aria-hidden="true">
        <button type="button" class="yp-format-item" data-yp-ctx-action="cut">
          ${svgIcon('scissors')}
          <span class="yp-format-item-label">잘라내기</span>
          <span class="yp-format-item-shortcut">Ctrl+X</span>
        </button>
        <button type="button" class="yp-format-item" data-yp-ctx-action="copy">
          ${svgIcon('copy')}
          <span class="yp-format-item-label">복사</span>
          <span class="yp-format-item-shortcut">Ctrl+C</span>
        </button>
        <button type="button" class="yp-format-item" data-yp-ctx-action="paste">
          ${svgIcon('clipboard')}
          <span class="yp-format-item-label">붙여넣기</span>
          <span class="yp-format-item-shortcut">Ctrl+V</span>
        </button>
        <hr class="yp-format-sep" aria-hidden="true">
        <button type="button" class="yp-format-item" data-yp-ctx-action="selectAll">
          ${svgIcon('check-all')}
          <span class="yp-format-item-label">모두 선택</span>
          <span class="yp-format-item-shortcut">Ctrl+A</span>
        </button>
        <div data-yp-ctx-card-wrap hidden>
          <hr class="yp-format-sep" aria-hidden="true">
          <button type="button" class="yp-format-item" data-yp-ctx-action="editCard">
            ${svgIcon('card-box')}
            <span class="yp-format-item-label">카드 박스 편집</span>
          </button>
        </div>
      </div>`;

    document.body.appendChild(dialog);

    const titleEl = dialog.querySelector('[data-yp-title]');
    const groupEl = dialog.querySelector('[data-yp-group]');
    const aaBtn = dialog.querySelector('[data-yp-aa-btn]');
    const aaMenu = dialog.querySelector('[data-yp-aa-menu]');
    const canvasWrap = dialog.querySelector('[data-yp-canvas-wrap]');
    const canvas = dialog.querySelector('[data-yp-canvas]');
    const imageInput = dialog.querySelector('[data-yp-image-input]');
    const statusMsg = dialog.querySelector('[data-yp-status-msg]');
    const statsEl = dialog.querySelector('[data-yp-stats]');
    const ctxMenu = dialog.querySelector('[data-yp-ctx-menu]');
    const ctxColorInput = dialog.querySelector('[data-yp-ctx-color-input]');
    const ctxBgInput = dialog.querySelector('[data-yp-ctx-bg-input]');

    let savedRange = null;
    let ctxRange = null;
    let colorPickerRange = null;
    let bgPickerRange = null;
    let statusTimer = null;
    let submodalOpen = false;
    let isDirty = false;
    let currentMeta = {};

    const flashStatus = (msg, isError) => {
      if (statusTimer) clearTimeout(statusTimer);
      statusMsg.textContent = msg || '';
      statusMsg.className = isError ? 'yp-editor-status-error' : '';
      if (msg) {
        statusTimer = setTimeout(() => {
          statusMsg.textContent = '';
          statusMsg.className = '';
        }, 4000);
      }
    };

    const updateStats = () => {
      const text = (canvas.textContent || '').replace(/\u200B/g, '').trim();
      statsEl.textContent = `${text.length.toLocaleString('ko-KR')}자`;
    };

    const saveSelection = () => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (canvas.contains(range.commonAncestorContainer)) {
        savedRange = range.cloneRange();
      }
    };

    const restoreSelection = () => {
      canvas.focus({ preventScroll: true });
      const sel = window.getSelection();
      if (savedRange && canvas.contains(savedRange.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(savedRange);
      } else if (sel.rangeCount === 0 || !canvas.contains(sel.anchorNode)) {
        const range = document.createRange();
        range.selectNodeContents(canvas);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    };

    const setFormatMenuOpen = (open) => {
      aaMenu.hidden = !open;
      aaBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    const hideContextMenu = () => {
      if (ctxMenu) ctxMenu.hidden = true;
    };

    const syncCtxQuickStates = () => {
      const map = { bold: 'bold', italic: 'italic', strike: 'strikeThrough' };
      ctxMenu.querySelectorAll('[data-yp-ctx-fmt]').forEach((btn) => {
        const key = btn.dataset.ypCtxFmt;
        let active = false;
        try { active = document.queryCommandState(map[key]); } catch (_e) {}
        btn.classList.toggle('is-active', Boolean(active));
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    };

    const openContextMenu = (x, y) => {
      setFormatMenuOpen(false);
      syncCtxQuickStates();
      const cardWrap = ctxMenu.querySelector('[data-yp-ctx-card-wrap]');
      if (cardWrap) {
        const inCard = ctxRange ? closestInCanvas(ctxRange.commonAncestorContainer, '.yp-card-box') : null;
        cardWrap.hidden = !inCard;
      }
      ctxMenu.hidden = false;
      ctxMenu.style.left = '0px';
      ctxMenu.style.top = '0px';
      const rect = ctxMenu.getBoundingClientRect();
      const pad = 8;
      const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
      const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
      ctxMenu.style.left = `${left}px`;
      ctxMenu.style.top = `${top}px`;
    };

    const restoreRange = (range) => {
      canvas.focus({ preventScroll: true });
      const sel = window.getSelection();
      if (range && canvas.contains(range.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(range);
        savedRange = range.cloneRange();
        return true;
      }
      return false;
    };

    const applyTextColor = (color, targetRange) => {
      const r = targetRange || ctxRange || savedRange;
      if (!restoreRange(r)) return;
      try {
        document.execCommand('styleWithCSS', false, true);
      } catch (_e) {}
      document.execCommand('foreColor', false, color);
      syncCanvasContrast(canvas);
      isDirty = true;
      saveSelection();
      updateStats();
    };

    const resetTextColor = (targetRange) => {
      const r = targetRange || ctxRange || savedRange;
      if (!restoreRange(r)) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const activeRange = sel.getRangeAt(0);
      const docFrag = activeRange.cloneRange();

      // Remove inline color styling on any element fully contained in or wrapping selection
      let container = activeRange.commonAncestorContainer;
      if (container.nodeType === 3) container = container.parentElement;
      let cleared = false;

      if (container && canvas.contains(container)) {
        const nodes = [];
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
        let cur = walker.currentNode;
        while (cur) {
          if (cur !== canvas && activeRange.intersectsNode(cur)) {
            nodes.push(cur);
          }
          cur = walker.nextNode();
        }
        nodes.forEach((el) => {
          if (el.tagName === 'FONT' && el.hasAttribute('color')) {
            el.removeAttribute('color');
            cleared = true;
          }
          if (el.style && el.style.color) {
            el.style.color = '';
            cleared = true;
          }
        });
      }

      // If selection is strictly inside a single colored inline node (partial selection),
      // override cleanly with theme-adaptive default color via foreColor
      if (!cleared) {
        try {
          document.execCommand('styleWithCSS', false, true);
        } catch (_e) {}
        document.execCommand('foreColor', false, 'inherit');
      } else {
        // Restore exact selection range and keep empty spans tidy
        sel.removeAllRanges();
        sel.addRange(docFrag);
      }
      syncCanvasContrast(canvas);
      isDirty = true;
      saveSelection();
      updateStats();
    };

    const applyHighlightColor = (color, targetRange) => {
      const r = targetRange || ctxRange || savedRange;
      if (!restoreRange(r)) return;
      try {
        document.execCommand('styleWithCSS', false, true);
      } catch (_e) {}
      let ok = false;
      try { ok = document.execCommand('hiliteColor', false, color); } catch (_e) {}
      if (!ok) {
        try { document.execCommand('backColor', false, color); } catch (_e) {}
      }
      syncCanvasContrast(canvas);
      isDirty = true;
      saveSelection();
      updateStats();
    };

    const resetHighlightColor = (targetRange) => {
      const r = targetRange || ctxRange || savedRange;
      if (!restoreRange(r)) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const activeRange = sel.getRangeAt(0);
      const docFrag = activeRange.cloneRange();

      let container = activeRange.commonAncestorContainer;
      if (container.nodeType === 3) container = container.parentElement;
      let cleared = false;

      if (container && canvas.contains(container)) {
        const nodes = [];
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
        let cur = walker.currentNode;
        while (cur) {
          if (cur !== canvas && activeRange.intersectsNode(cur)) {
            nodes.push(cur);
          }
          cur = walker.nextNode();
        }
        nodes.forEach((el) => {
          if (el.style && el.style.backgroundColor) {
            el.style.backgroundColor = '';
            cleared = true;
          }
        });
      }

      if (!cleared) {
        try {
          document.execCommand('styleWithCSS', false, true);
        } catch (_e) {}
        try { document.execCommand('hiliteColor', false, 'transparent'); } catch (_e) {}
      } else {
        sel.removeAllRanges();
        sel.addRange(docFrag);
      }
      syncCanvasContrast(canvas);
      isDirty = true;
      saveSelection();
      updateStats();
    };

    const closestInCanvas = (node, selector) => {
      let cur = node && node.nodeType === 1 ? node : node && node.parentElement;
      while (cur && cur !== canvas) {
        if (cur.matches && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };

    const moveCaretToStart = (node) => {
      const range = document.createRange();
      const sel = window.getSelection();
      range.selectNodeContents(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    };

    const syncCheckboxes = () => {
      canvas.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
        if (chk.checked) chk.setAttribute('checked', 'checked');
        else chk.removeAttribute('checked');
      });
    };

    let contrastTimer = null;
    const scheduleContrastSync = () => {
      if (contrastTimer) clearTimeout(contrastTimer);
      contrastTimer = setTimeout(() => {
        contrastTimer = null;
        if (dialog.open) syncCanvasContrast(canvas);
      }, 60);
    };

    const getCleanHtml = () => {
      syncCheckboxes();
      const clone = canvas.cloneNode(true);
      stripAutoContrastAttrs(clone);
      return clone.innerHTML;
    };

    const getState = () => ({
      title: titleEl.value.trim(),
      groupId: groupEl ? groupEl.value : undefined,
      html: getCleanHtml(),
      meta: currentMeta,
      dirty: isDirty,
    });

    // Formatting commands (exact mapping of screenshot menu)
    const applyCommand = (cmd, explicitRange) => {
      if (explicitRange) {
        if (!restoreRange(explicitRange)) {
          restoreSelection();
        }
      } else {
        restoreSelection();
      }
      const useCss = cmd !== 'bold' && cmd !== 'italic' && cmd !== 'strike';
      try {
        document.execCommand('styleWithCSS', false, useCss);
      } catch (_e) {}

      if (cmd === 'h1' || cmd === 'h2' || cmd === 'h3' || cmd === 'h4') {
        const targetTag = cmd.toUpperCase();
        const sel = window.getSelection();
        const existingHeading = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, 'h1,h2,h3,h4') : null;
        if (existingHeading && existingHeading.tagName === targetTag) {
          document.execCommand('formatBlock', false, 'P');
        } else {
          document.execCommand('formatBlock', false, targetTag);
        }
      } else if (cmd === 'bullet') {
        document.execCommand('insertUnorderedList', false, null);
      } else if (cmd === 'ordered') {
        document.execCommand('insertOrderedList', false, null);
      } else if (cmd === 'task') {
        document.execCommand(
          'insertHTML',
          false,
          '<div class="task-list-item"><input type="checkbox"><span class="task-text">&#8203;</span></div>'
        );
      } else if (cmd === 'indent' || cmd === 'outdent') {
        const sel = window.getSelection();
        const task = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, '.task-list-item') : null;
        if (task) {
          const cur = parseInt(task.style.marginLeft || '0', 10) || 0;
          const next = cmd === 'indent' ? Math.min(240, cur + 24) : Math.max(0, cur - 24);
          task.style.marginLeft = next > 0 ? `${next}px` : '';
        } else {
          document.execCommand(cmd, false, null);
        }
      } else if (cmd === 'bold') {
        document.execCommand('bold', false, null);
      } else if (cmd === 'italic') {
        document.execCommand('italic', false, null);
      } else if (cmd === 'strike') {
        document.execCommand('strikeThrough', false, null);
      }

      isDirty = true;
      saveSelection();
      updateStats();
    };

    const handleOpenLink = () => {
      saveSelection();
      const sel = window.getSelection();
      const selectedText = sel ? sel.toString() : '';
      const existingA = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, 'a') : null;

      submodalOpen = true;
      openLinkModal({
        host: dialog,
        isEdit: Boolean(existingA),
        url: existingA ? existingA.getAttribute('href') || 'https://' : 'https://',
        label: existingA ? existingA.textContent || '' : selectedText,
        onClose: () => {
          submodalOpen = false;
        },
        onUnlink: () => {
          if (existingA && existingA.parentNode) {
            const textNode = document.createTextNode(existingA.textContent || '');
            existingA.parentNode.replaceChild(textNode, existingA);
            isDirty = true;
          }
          restoreSelection();
        },
        onApply: (url, label) => {
          restoreSelection();
          if (existingA) {
            existingA.setAttribute('href', url);
            existingA.setAttribute('target', '_blank');
            existingA.setAttribute('rel', 'noopener noreferrer');
            existingA.textContent = label;
          } else {
            document.execCommand(
              'insertHTML',
              false,
              `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
            );
          }
          isDirty = true;
          saveSelection();
          updateStats();
        },
      });
    };

    const handleOpenTable = () => {
      saveSelection();
      const sel = window.getSelection();
      const existingTable = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, 'table') : null;

      submodalOpen = true;
      openTableModal({
        host: dialog,
        isEdit: Boolean(existingTable),
        initial: existingTable ? parseTableElement(existingTable) : null,
        onClose: () => {
          submodalOpen = false;
        },
        onApply: (data) => {
          const tableHtml = buildTableHtml(data);
          restoreSelection();
          if (existingTable && existingTable.parentNode) {
            const wrap = document.createElement('div');
            wrap.innerHTML = tableHtml;
            existingTable.parentNode.replaceChild(wrap.firstElementChild, existingTable);
          } else {
            document.execCommand('insertHTML', false, tableHtml + '<p><br></p>');
          }
          isDirty = true;
          saveSelection();
          updateStats();
        },
      });
    };

    const handleOpenCardBox = (explicitCard) => {
      saveSelection();
      const sel = window.getSelection();
      const existingCard = explicitCard || (sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, '.yp-card-box') : null);
      const existingTitleEl = existingCard ? existingCard.querySelector(':scope > .yp-card-title') : null;
      const initialBg = existingCard
        ? (existingCard.dataset.ypCardColor || existingCard.style.backgroundColor || CARD_BOX_PRESETS[0].bg)
        : CARD_BOX_PRESETS[0].bg;
      const initialAccent = existingCard ? existingCard.dataset.ypCardAccent === '1' : false;

      submodalOpen = true;
      openCardBoxModal({
        host: dialog,
        isEdit: Boolean(existingCard),
        title: existingTitleEl ? (existingTitleEl.textContent || '').trim() : '',
        bgColor: initialBg,
        hasAccentBar: initialAccent,
        onClose: () => {
          submodalOpen = false;
        },
        onUnwrap: () => {
          if (existingCard && existingCard.parentNode) {
            const frag = document.createDocumentFragment();
            while (existingCard.firstChild) {
              const child = existingCard.firstChild;
              if (child.nodeType === 1 && child.classList && child.classList.contains('yp-card-title')) {
                const p = document.createElement('p');
                p.innerHTML = `<strong>${escapeHtml(child.textContent || '')}</strong>`;
                frag.appendChild(p);
                existingCard.removeChild(child);
              } else {
                frag.appendChild(child);
              }
            }
            existingCard.parentNode.replaceChild(frag, existingCard);
            syncCanvasContrast(canvas);
            isDirty = true;
            updateStats();
          }
        },
        onApply: ({ title, bgColor, hasAccentBar }) => {
          if (existingCard) {
            applyCardBoxStyles(existingCard, bgColor, hasAccentBar);
            const curTitleEl = existingCard.querySelector(':scope > .yp-card-title');
            if (title) {
              if (curTitleEl) {
                curTitleEl.textContent = title;
              } else {
                const tEl = document.createElement('div');
                tEl.className = 'yp-card-title';
                tEl.style.fontWeight = '700';
                tEl.style.marginBottom = '6px';
                tEl.textContent = title;
                existingCard.insertBefore(tEl, existingCard.firstChild);
              }
            } else if (curTitleEl) {
              curTitleEl.remove();
            }
            syncCanvasContrast(canvas);
            isDirty = true;
            saveSelection();
            updateStats();
            return;
          }

          restoreSelection();
          const card = document.createElement('div');
          applyCardBoxStyles(card, bgColor, hasAccentBar);
          if (title) {
            const tEl = document.createElement('div');
            tEl.className = 'yp-card-title';
            tEl.style.fontWeight = '700';
            tEl.style.marginBottom = '6px';
            tEl.textContent = title;
            card.appendChild(tEl);
          }
          const bodyP = document.createElement('p');
          bodyP.innerHTML = '<br>';
          card.appendChild(bodyP);

          const trailingP = document.createElement('p');
          trailingP.innerHTML = '<br>';

          // Insert cleanly at caret/selection
          const curSel = window.getSelection();
          const selectedTxt = curSel ? curSel.toString().trim() : '';
          if (selectedTxt) {
            bodyP.textContent = selectedTxt;
          }
          if (curSel && curSel.rangeCount && canvas.contains(curSel.getRangeAt(0).commonAncestorContainer)) {
            const range = curSel.getRangeAt(0);
            range.deleteContents();
            const anchorBlock = closestInCanvas(range.startContainer, 'p,div,h1,h2,h3,h4,blockquote,li');
            if (anchorBlock && anchorBlock.parentNode === canvas) {
              if (!(anchorBlock.textContent || '').trim() && !anchorBlock.querySelector('img,table')) {
                anchorBlock.replaceWith(card, trailingP);
              } else {
                anchorBlock.after(card, trailingP);
              }
            } else {
              range.insertNode(trailingP);
              range.insertNode(card);
            }
          } else {
            canvas.appendChild(card);
            canvas.appendChild(trailingP);
          }

          syncCanvasContrast(canvas);
          moveCaretToStart(bodyP);
          if (selectedTxt) {
            const s = window.getSelection();
            const r = document.createRange();
            r.selectNodeContents(bodyP);
            r.collapse(false);
            s.removeAllRanges();
            s.addRange(r);
          }
          isDirty = true;
          saveSelection();
          updateStats();
        },
      });
    };

    const insertImageFiles = async (files) => {
      if (!files || !files.length) return;
      for (const file of files) {
        if (!file.type || !file.type.startsWith('image/')) continue;
        try {
          const dataUrl = await readImageFileAsDataUrl(file);
          restoreSelection();
          document.execCommand('insertHTML', false, `<img src="${dataUrl}" alt="${escapeHtml(file.name || '이미지')}"><p><br></p>`);
          isDirty = true;
          saveSelection();
        } catch (err) {
          flashStatus(`이미지 삽입 실패: ${err.message || err}`, true);
        }
      }
      updateStats();
    };

    const handleExportHtml = async () => {
      const st = getState();
      const title = st.title || '문서';
      const safeName = title.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_') + '.html';
      const htmlDoc = buildStandaloneHtml(title, st.html);
      const res = await saveTextFile(safeName, htmlDoc, 'text/html', 'HTML Files', 'html');
      if (!res.ok) {
        flashStatus(`HTML 내보내기 실패: ${res.error || '알 수 없는 오류'}`, true);
      }
    };

    const handleExportPdf = () => {
      const st = getState();
      if (typeof opts.onPdfExport === 'function') {
        opts.onPdfExport(st);
        return;
      }
      let pdfRoot = document.getElementById('pdfExportRoot');
      if (!pdfRoot) {
        pdfRoot = document.createElement('section');
        pdfRoot.id = 'pdfExportRoot';
        pdfRoot.setAttribute('aria-hidden', 'true');
        document.body.appendChild(pdfRoot);
      }
      pdfRoot.innerHTML = '';
      if (st.title) {
        const h1 = document.createElement('h1');
        h1.className = 'yp-pdf-doc-title';
        h1.textContent = st.title;
        pdfRoot.appendChild(h1);
      }
      const content = document.createElement('div');
      content.className = 'pdf-content';
      content.innerHTML = st.html || '';
      pdfRoot.appendChild(content);
      window.print();
    };

    const handleSave = (closeAfter) => {
      const st = getState();
      if (typeof opts.onSave === 'function') {
        const ok = opts.onSave(st, closeAfter);
        if (ok === false) return;
      }
      isDirty = false;
      if (closeAfter) {
        closeDialog(false);
      } else {
        flashStatus('저장됨');
      }
    };

    const closeDialog = (invokeOnClose) => {
      setFormatMenuOpen(false);
      hideContextMenu();
      if (dialog.open) dialog.close();
      if (invokeOnClose && typeof opts.onClose === 'function') {
        opts.onClose(getState());
      }
    };

    // Wire toolbar events (preventDefault on mousedown preserves editor selection!)
    dialog.querySelector('.yp-editor-toolbar').addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) {
        e.preventDefault();
      }
    });

    aaBtn.addEventListener('click', (e) => {
      e.preventDefault();
      saveSelection();
      setFormatMenuOpen(aaMenu.hidden);
    });

    aaMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-yp-cmd]');
      if (!btn) return;
      e.preventDefault();
      setFormatMenuOpen(false);
      applyCommand(btn.dataset.ypCmd);
    });

    dialog.querySelector('[data-yp-link]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      handleOpenLink();
    });

    dialog.querySelector('[data-yp-image]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      saveSelection();
      imageInput.click();
    });

    imageInput.addEventListener('change', async () => {
      const files = Array.from(imageInput.files || []);
      imageInput.value = '';
      await insertImageFiles(files);
    });

    dialog.querySelector('[data-yp-table]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      handleOpenTable();
    });

    dialog.querySelector('[data-yp-card]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      handleOpenCardBox();
    });

    dialog.querySelector('[data-yp-html]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      void handleExportHtml();
    });

    dialog.querySelector('[data-yp-pdf]').addEventListener('click', (e) => {
      e.preventDefault();
      setFormatMenuOpen(false);
      handleExportPdf();
    });

    dialog.querySelector('[data-yp-theme-toggle]').addEventListener('click', (e) => {
      e.preventDefault();
      toggleTheme();
    });

    dialog.querySelector('[data-yp-save]').addEventListener('click', () => handleSave(true));
    dialog.querySelector('[data-yp-close]').addEventListener('click', () => closeDialog(true));

    const delBtn = dialog.querySelector('[data-yp-delete]');
    if (delBtn && typeof opts.onDelete === 'function') {
      delBtn.addEventListener('click', () => opts.onDelete(getState()));
    }

    // Close AA dropdown / context menu when clicking outside
    dialog.addEventListener('mousedown', (e) => {
      if (!aaMenu.hidden && !e.target.closest('.yp-format-wrap')) {
        setFormatMenuOpen(false);
      }
      if (!ctxMenu.hidden && !e.target.closest('.yp-context-menu')) {
        hideContextMenu();
      }
    });

    canvasWrap.addEventListener('scroll', () => {
      if (!ctxMenu.hidden) hideContextMenu();
    });

    // Right-click context menu when text is selected inside the editor
    canvas.addEventListener('contextmenu', (e) => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) {
        hideContextMenu();
        return; // keep native menu when nothing is selected
      }
      const range = sel.getRangeAt(0);
      if (!canvas.contains(range.commonAncestorContainer) || !sel.toString().length) {
        hideContextMenu();
        return;
      }
      e.preventDefault();
      ctxRange = range.cloneRange();
      savedRange = ctxRange.cloneRange();
      openContextMenu(e.clientX, e.clientY);
    });

    ctxMenu.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) {
        e.preventDefault();
      }
    });

    ctxMenu.addEventListener('click', async (e) => {
      const colorBtn = e.target.closest('[data-yp-ctx-color]');
      if (colorBtn) {
        e.preventDefault();
        const color = colorBtn.dataset.ypCtxColor;
        hideContextMenu();
        applyTextColor(color, ctxRange);
        return;
      }

      if (e.target.closest('[data-yp-ctx-color-reset]')) {
        e.preventDefault();
        hideContextMenu();
        resetTextColor(ctxRange);
        return;
      }

      if (e.target.closest('[data-yp-ctx-color-custom]')) {
        e.preventDefault();
        colorPickerRange = ctxRange ? ctxRange.cloneRange() : (savedRange ? savedRange.cloneRange() : null);
        hideContextMenu();
        ctxColorInput.click();
        return;
      }

      const bgBtn = e.target.closest('[data-yp-ctx-bg]');
      if (bgBtn) {
        e.preventDefault();
        const color = bgBtn.dataset.ypCtxBg;
        hideContextMenu();
        applyHighlightColor(color, ctxRange);
        return;
      }

      if (e.target.closest('[data-yp-ctx-bg-reset]')) {
        e.preventDefault();
        hideContextMenu();
        resetHighlightColor(ctxRange);
        return;
      }

      if (e.target.closest('[data-yp-ctx-bg-custom]')) {
        e.preventDefault();
        bgPickerRange = ctxRange ? ctxRange.cloneRange() : (savedRange ? savedRange.cloneRange() : null);
        hideContextMenu();
        ctxBgInput.click();
        return;
      }

      const fmtBtn = e.target.closest('[data-yp-ctx-fmt]');
      if (fmtBtn) {
        e.preventDefault();
        const cmd = fmtBtn.dataset.ypCtxFmt;
        const targetRange = ctxRange ? ctxRange.cloneRange() : null;
        hideContextMenu();
        applyCommand(cmd, targetRange);
        return;
      }

      const actionBtn = e.target.closest('[data-yp-ctx-action]');
      if (!actionBtn) return;
      e.preventDefault();
      const action = actionBtn.dataset.ypCtxAction;
      hideContextMenu();

      if (action === 'cut') {
        if (!restoreRange(ctxRange)) return;
        const txt = window.getSelection().toString();
        let ok = false;
        try { ok = document.execCommand('cut'); } catch (_e) {}
        if (!ok && navigator.clipboard && txt) {
          try {
            await navigator.clipboard.writeText(txt);
            const sel = window.getSelection();
            if (sel.rangeCount) sel.getRangeAt(0).deleteContents();
          } catch (_e) {
            flashStatus('Ctrl+X로 잘라내기 하세요.', true);
            return;
          }
        }
        isDirty = true;
        updateStats();
      } else if (action === 'copy') {
        if (!restoreRange(ctxRange)) return;
        const txt = window.getSelection().toString();
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(txt);
          } else {
            document.execCommand('copy');
          }
        } catch (_e) {
          try { document.execCommand('copy'); } catch (_e2) {}
        }
      } else if (action === 'paste') {
        restoreRange(ctxRange);
        if (navigator.clipboard && navigator.clipboard.readText) {
          try {
            const txt = await navigator.clipboard.readText();
            if (txt) {
              document.execCommand('insertText', false, txt);
              isDirty = true;
              updateStats();
            }
          } catch (_e) {
            flashStatus('Ctrl+V로 붙여넣기 하세요.');
          }
        } else {
          flashStatus('Ctrl+V로 붙여넣기 하세요.');
        }
      } else if (action === 'selectAll') {
        canvas.focus({ preventScroll: true });
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(canvas);
        sel.removeAllRanges();
        sel.addRange(range);
        saveSelection();
      } else if (action === 'editCard') {
        const card = ctxRange ? closestInCanvas(ctxRange.commonAncestorContainer, '.yp-card-box') : null;
        if (card) handleOpenCardBox(card);
      }
    });

    ctxColorInput.addEventListener('input', () => {
      if (colorPickerRange) {
        applyTextColor(ctxColorInput.value, colorPickerRange);
      }
    });
    ctxColorInput.addEventListener('change', () => {
      if (colorPickerRange) {
        applyTextColor(ctxColorInput.value, colorPickerRange);
      }
      colorPickerRange = null;
    });

    ctxBgInput.addEventListener('input', () => {
      if (bgPickerRange) {
        applyHighlightColor(ctxBgInput.value, bgPickerRange);
      }
    });
    ctxBgInput.addEventListener('change', () => {
      if (bgPickerRange) {
        applyHighlightColor(ctxBgInput.value, bgPickerRange);
      }
      bgPickerRange = null;
    });

    // Clicking empty area in canvas wrap focuses canvas
    canvasWrap.addEventListener('mousedown', (e) => {
      if (e.target === canvasWrap) {
        e.preventDefault();
        canvas.focus();
      }
    });

    // Selection tracking & dirty state
    document.addEventListener('selectionchange', () => {
      if (dialog.open) saveSelection();
    });

    canvas.addEventListener('input', () => {
      isDirty = true;
      updateStats();
      scheduleContrastSync();
      // Auto-convert "[]" at line start into checkbox (keeps Memo convenience)
      const sel = window.getSelection();
      if (sel && sel.rangeCount && sel.anchorNode && sel.anchorNode.nodeType === 3) {
        const txt = sel.anchorNode.textContent || '';
        if (/^\s*\[\]\s$/.test(txt)) {
          const block = closestInCanvas(sel.anchorNode, 'div,p');
          if (block && !block.classList.contains('task-list-item') && !block.querySelector('input[type="checkbox"]')) {
            block.className = 'task-list-item';
            block.innerHTML = '<input type="checkbox"><span class="task-text">&#8203;</span>';
            moveCaretToStart(block.querySelector('.task-text'));
          }
        }
      }
    });

    canvas.addEventListener('change', (e) => {
      if (e.target && e.target.type === 'checkbox') {
        if (e.target.checked) e.target.setAttribute('checked', 'checked');
        else e.target.removeAttribute('checked');
        isDirty = true;
      }
    });

    // Click image -> Lightbox zoom viewer
    canvas.addEventListener('click', (e) => {
      if (e.target && e.target.tagName === 'IMG') {
        openLightbox(e.target.currentSrc || e.target.src);
      }
    });

    // Paste image directly from clipboard
    canvas.addEventListener('paste', async (e) => {
      const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
      const imageFiles = items
        .filter((it) => it.kind === 'file' && it.type && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter(Boolean);
      if (imageFiles.length > 0) {
        e.preventDefault();
        await insertImageFiles(imageFiles);
      } else {
        scheduleContrastSync();
      }
    });

    // Smart Enter & Tab & Keyboard Shortcuts inside editor
    const handleTaskEnter = (e) => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return false;
      const task = closestInCanvas(sel.anchorNode, '.task-list-item');
      if (!task) return false;
      e.preventDefault();
      const span = task.querySelector('.task-text');
      if (!span || span.textContent.replace(/\u200B/g, '').trim() === '') {
        const p = document.createElement('div');
        p.innerHTML = '<br>';
        task.after(p);
        task.remove();
        moveCaretToStart(p);
        return true;
      }
      const range = sel.getRangeAt(0);
      range.setEndAfter(span.lastChild || span);
      const right = range.extractContents();
      const next = document.createElement('div');
      next.className = 'task-list-item';
      next.innerHTML = '<input type="checkbox"><span class="task-text"></span>';
      const nextSpan = next.querySelector('.task-text');
      nextSpan.appendChild(right);
      if (nextSpan.textContent.replace(/\u200B/g, '') === '') {
        nextSpan.innerHTML = '&#8203;';
      }
      task.after(next);
      moveCaretToStart(nextSpan);
      return true;
    };

    dialog.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (submodalOpen) return;
        e.preventDefault();
        if (!ctxMenu.hidden) {
          hideContextMenu();
          restoreRange(ctxRange);
          return;
        }
        if (!aaMenu.hidden) {
          setFormatMenuOpen(false);
          aaBtn.focus();
          return;
        }
        closeDialog(true);
        return;
      }

      if (ctrl && !e.shiftKey && !e.altKey) {
        const code = e.code || '';
        if (key === 's' || code === 'KeyS') {
          e.preventDefault();
          handleSave(false);
          return;
        }
        if (document.activeElement === titleEl) return;
        if (key === '1' || code === 'Digit1') { e.preventDefault(); applyCommand('h1'); return; }
        if (key === '2' || code === 'Digit2') { e.preventDefault(); applyCommand('h2'); return; }
        if (key === '3' || code === 'Digit3') { e.preventDefault(); applyCommand('h3'); return; }
        if (key === '4' || code === 'Digit4') { e.preventDefault(); applyCommand('h4'); return; }
        if (key === '5' || code === 'Digit5') { e.preventDefault(); applyCommand('strike'); return; }
        if (key === 'b' || code === 'KeyB') { e.preventDefault(); applyCommand('bold'); return; }
        if (key === 'i' || code === 'KeyI') { e.preventDefault(); applyCommand('italic'); return; }
        if (key === 'k' || code === 'KeyK') { e.preventDefault(); handleOpenLink(); return; }
        if (e.key === ']' || code === 'BracketRight') { e.preventDefault(); applyCommand('indent'); return; }
        if (e.key === '[' || code === 'BracketLeft') { e.preventDefault(); applyCommand('outdent'); return; }
      }
    });

    canvas.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const sel = window.getSelection();
        const inList = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, 'li, .task-list-item') : null;
        if (inList) {
          applyCommand(e.shiftKey ? 'outdent' : 'indent');
        } else if (e.shiftKey) {
          applyCommand('outdent');
        } else {
          document.execCommand('insertHTML', false, '&nbsp;&nbsp;&nbsp;&nbsp;');
          isDirty = true;
        }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        const sel = window.getSelection();
        const cardTitle = sel && sel.anchorNode ? closestInCanvas(sel.anchorNode, '.yp-card-title') : null;
        if (cardTitle) {
          e.preventDefault();
          const nextP = document.createElement('p');
          nextP.innerHTML = '<br>';
          cardTitle.after(nextP);
          moveCaretToStart(nextP);
          isDirty = true;
          updateStats();
          return;
        }
        if (handleTaskEnter(e)) {
          isDirty = true;
          updateStats();
        }
      }
    });

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (submodalOpen) return;
      if (!ctxMenu.hidden) {
        hideContextMenu();
        return;
      }
      if (!aaMenu.hidden) {
        setFormatMenuOpen(false);
        return;
      }
      closeDialog(true);
    });

    titleEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        canvas.focus();
      }
    });
    titleEl.addEventListener('input', () => { isDirty = true; });
    if (groupEl) {
      groupEl.addEventListener('change', () => { isDirty = true; });
    }

    return {
      dialog,
      open(data) {
        currentMeta = data.meta || {};
        titleEl.value = data.title || '';
        if (groupEl && Array.isArray(data.groups)) {
          groupEl.innerHTML = data.groups
            .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`)
            .join('');
          groupEl.value = data.groupId || (data.groups[0] && data.groups[0].id) || '';
        }
        canvas.innerHTML = data.html || '';
        isDirty = false;
        savedRange = null;
        ctxRange = null;
        colorPickerRange = null;
        bgPickerRange = null;
        setFormatMenuOpen(false);
        hideContextMenu();
        dialog.setAttribute('data-yp-theme', getTheme());
        applyThemeToDOM(getTheme());
        flashStatus('');
        updateStats();
        if (!dialog.open) dialog.showModal();
        try {
          document.execCommand('styleWithCSS', false, true);
        } catch (_e) {}
        setTimeout(() => {
          if (data.focusBody) {
            canvas.focus();
          } else {
            titleEl.focus();
          }
        }, 10);
      },
      close() {
        closeDialog(false);
      },
      isOpen() {
        return dialog.open;
      },
      getState,
      flashStatus,
      openLightbox,
      setTheme,
      getTheme,
    };
  }

  window.YPEditor = {
    create: createEditor,
    openLightbox,
    getTheme,
    setTheme,
    toggleTheme,
    onThemeChange(fn) {
      themeListeners.add(fn);
      return () => themeListeners.delete(fn);
    },
    buildStandaloneHtml,
    saveTextFile,
  };
})();
