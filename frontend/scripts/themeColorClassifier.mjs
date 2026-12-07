// Picks the dark-mode value for a colour that was designed for a light page.
// Used by scripts/theme-colors.mjs. Token values live in
// packages/shared-ui/src/theme.css.

export const ROLE = {
  TEXT: 'text',
  BG: 'bg',
  BORDER: 'border',
  SHADOW: 'shadow',
  CUSTOM: 'custom',
};

// Hue families for tinted colours, by OKLCH hue (degrees). Each family has
// --dk-<family>-bg, -border, -line and -fg tokens.
const FAMILIES = [
  [0, 'red'],
  [36, 'orange'],
  [62, 'amber'],
  [110, 'green'],
  [175, 'teal'],
  [205, 'cyan'],
  [235, 'blue'],
  [275, 'violet'],
  [320, 'pink'],
  [350, 'red'],
];

// Neutral ramps: [minimum OKLCH lightness of the light colour, dark token].
const BG_RAMP = [
  [0.995, 'surface'],
  [0.975, 'surface-2'],
  [0.95, 'surface-3'],
  [0.9, 'surface-4'],
  [0.75, 'surface-5'],
];
const TEXT_RAMP = [
  [0.78, 'text-4'],
  [0.6, 'text-3'],
  [0.42, 'text-2'],
  [0, 'text'],
];
const BORDER_RAMP = [
  [0.95, 'border-subtle'],
  [0.86, 'border'],
  [0, 'border-strong'],
];

// Grey if chroma is low both absolutely and relative to the room a light colour
// has left. Pale tints (#fdece4, #eaf1fe) carry little chroma but are not grey.
const NEUTRAL_CHROMA = 0.03;
const NEUTRAL_RELATIVE_CHROMA = 0.22;
const PASTEL_CHROMA = 0.12;

const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };

function parseNumber(part, scale) {
  const s = part.trim();
  if (s.endsWith('%')) return (parseFloat(s) / 100) * scale;
  return parseFloat(s);
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

export function parseColor(text) {
  const t = text.trim().toLowerCase();
  if (NAMED[t]) return NAMED[t];
  if (t.startsWith('#')) {
    let h = t.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const fn = t.match(/^(rgba?|hsla?)\((.*)\)$/);
  if (!fn) return null;
  const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const alpha = parts[3] !== undefined ? parseNumber(parts[3], 1) : 1;
  if (fn[1].startsWith('rgb')) {
    return [parseNumber(parts[0], 255), parseNumber(parts[1], 255), parseNumber(parts[2], 255), alpha];
  }
  const [r, g, b] = hslToRgb(parseFloat(parts[0]), parseNumber(parts[1], 1), parseNumber(parts[2], 1));
  return [r, g, b, alpha];
}

function toOklch([r, g, b]) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function classifyColor(text) {
  const rgba = parseColor(text);
  if (!rgba || rgba.some((v) => Number.isNaN(v))) return null;
  const { L, C, H } = toOklch(rgba);
  const neutral = C < NEUTRAL_CHROMA && C / (1.01 - L) < NEUTRAL_RELATIVE_CHROMA;
  return { rgba, alpha: rgba[3], L, C, H, neutral };
}

function family(H) {
  let name = FAMILIES[0][1];
  for (const [start, fam] of FAMILIES) if (H >= start) name = fam;
  return name;
}

function fromRamp(ramp, L) {
  for (const [min, token] of ramp) if (L >= min) return `var(--dk-${token})`;
  return null;
}

const round = (n) => Math.round(n * 1000) / 1000;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function translucent(role, c) {
  const a = c.alpha;
  if (a === 0) return null;
  if (c.neutral && c.L < 0.35) {
    // Black overlays: hover washes, dividers, muted text.
    if (role === ROLE.TEXT) return `rgba(255, 255, 255, ${round(clamp(a + 0.1, 0.5, 0.92))})`;
    if (role === ROLE.BG) return a <= 0.15 ? `rgba(255, 255, 255, ${round(a * 1.5)})` : null;
    if (role === ROLE.BORDER) return `rgba(255, 255, 255, ${round(clamp(a * 1.2, 0.08, 0.3))})`;
    return null;
  }
  if (c.neutral && c.L > 0.93) {
    // White washes: frosted panels. Faint highlights on coloured fills stay.
    if (role === ROLE.BG && a >= 0.5) return `color-mix(in srgb, var(--dk-surface) ${Math.round(a * 100)}%, transparent)`;
    if (role === ROLE.BORDER && a >= 0.5) return 'var(--dk-border)';
    return null;
  }
  if (!c.neutral && role === ROLE.TEXT && a >= 0.6) return `var(--dk-${family(c.H)}-fg)`;
  return null;
}

// Returns the dark value for a colour in a role, or null to keep the colour as is.
export function darkTokenFor(role, c) {
  if (c.alpha < 0.9) return translucent(role, c);
  const fam = family(c.H);
  if (role === ROLE.TEXT) {
    if (c.neutral) return c.L >= 0.93 ? null : fromRamp(TEXT_RAMP, c.L);
    return c.L >= 0.84 ? null : `var(--dk-${fam}-fg)`;
  }
  if (role === ROLE.BG) {
    if (c.neutral) return c.L >= 0.75 ? fromRamp(BG_RAMP, c.L) : null;
    if (c.L >= 0.86) return `var(--dk-${fam}-bg)`;
    // Pastel fills (#fca5a5, #dbc597) carry dark text; they become a deeper tint.
    // Vivid fills (badges, buttons) keep their colour.
    if (c.L >= 0.72 && c.C < PASTEL_CHROMA) return `var(--dk-${fam}-border)`;
    return null;
  }
  if (role === ROLE.BORDER) {
    // A white border cuts a shape out of a white page, so it follows the surface.
    if (c.neutral) return c.L >= 0.995 ? 'var(--dk-surface)' : fromRamp(BORDER_RAMP, c.L);
    if (c.L >= 0.78) return `var(--dk-${fam}-border)`;
    if (c.L < 0.55) return `var(--dk-${fam}-line)`;
    return null;
  }
  return null;
}
