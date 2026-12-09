#!/usr/bin/env node
// Dark mode colour pass for every stylesheet in the app.
//
// Each colour literal that only works on a light page becomes
//   light-dark(<original>, var(--dk-<token>))
// so light mode keeps the original value byte for byte, and dark mode reads a
// token from packages/shared-ui/src/theme.css. The dark token is chosen from the
// CSS property (text, background, border) and from the colour itself
// (lightness, and hue family for tinted colours).
//
//   node scripts/theme-colors.mjs --check     list colours that still need a dark value (exit 1 if any)
//   node scripts/theme-colors.mjs --write     rewrite them in place
//   node scripts/theme-colors.mjs --write path/to/file.css ...
//   node scripts/theme-colors.mjs --write --js path/to/Component.jsx   inline style objects, checked files only
//
// Opt out for one declaration with a trailing `/* theme: fixed */` comment, or for
// a whole rule by putting that comment first in the rule.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { classifyColor, darkTokenFor, ROLE } from './themeColorClassifier.mjs';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', '.vite']);
const FIXED_MARK = /theme:\s*fixed/;

const GLOBAL_CSS = path.join(FRONTEND, 'packages/shared-ui/src/global.css');
const NO_VARS = new Map();

const TEXT_PROPS = new Set([
  'color', 'caret-color', '-webkit-text-fill-color', 'text-decoration', 'text-decoration-color',
  'fill', '-webkit-text-stroke', '-webkit-text-stroke-color', 'text-emphasis-color',
]);
const BG_PROPS = new Set(['background', 'background-color', 'background-image', 'scrollbar-color']);
const SHADOW_PROPS = new Set(['box-shadow', 'text-shadow', 'filter', '-webkit-box-shadow']);

function roleForProp(prop) {
  const p = prop.toLowerCase();
  if (p.startsWith('--')) return ROLE.CUSTOM;
  if (TEXT_PROPS.has(p)) return ROLE.TEXT;
  if (BG_PROPS.has(p)) return ROLE.BG;
  if (SHADOW_PROPS.has(p)) return ROLE.SHADOW;
  if (p.startsWith('border') || p.startsWith('outline') || p.startsWith('column-rule') || p === 'stroke') return ROLE.BORDER;
  return null;
}

// Custom property: guess the role from its name, else from the colour. A generic
// name (--pill-color) holding a solid colour is often used as both fill and text,
// so it keeps its colour.
function roleForCustomProp(name, color) {
  const n = name.toLowerCase();
  if (/(^|-)(bg|background|surface|canvas|fill|panel|card|row|stripe|hover|track|thumb|tint|wash|chip)(-|$)/.test(n)) return ROLE.BG;
  if (/(^|-)(border|line|divider|stroke|ring|outline|rule|separator|grid)(-|$)/.test(n)) return ROLE.BORDER;
  if (/(^|-)(text|fg|ink|label|muted|heading|title|caption|link|icon|placeholder)(-|$)/.test(n)) return ROLE.TEXT;
  if (!color) return null;
  if (color.neutral) return color.L >= 0.7 ? ROLE.BG : ROLE.TEXT;
  return color.L >= 0.86 ? ROLE.BG : null;
}

// Split a value into top-level comma segments, keeping offsets.
function topLevelSegments(value) {
  const segs = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i];
    if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    else if (c === ',' && depth === 0) { segs.push([start, i]); start = i + 1; }
  }
  segs.push([start, value.length]);
  return segs;
}

// A box-shadow segment with no blur (e.g. `0 0 0 1px #ddd`, `inset 0 -1px 0 #eee`) draws a line.
function isRingShadow(segment) {
  const lengths = segment.replace(/rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b|inset/gi, ' ').trim().split(/\s+/).filter(Boolean);
  if (lengths.length < 3) return lengths.length === 2;
  const blur = parseFloat(lengths[2]);
  return blur === 0;
}

const COLOR_FN = /^(rgba?|hsla?)\(/i;
const NAMED = /^(white|black)(?![\w-])/i;
const HEX = /^#[0-9a-f]{3,8}(?![\w-])/i;
const SKIP_FN = new Set(['light-dark', 'var', 'url', 'color-mix', 'env', 'attr', 'image-set', 'element']);

// Find colour tokens that are not already inside light-dark(), var(), url().
function findColorTokens(value, colorVars) {
  const tokens = [];
  const stack = [];
  let i = 0;
  while (i < value.length) {
    const rest = value.slice(i);
    const fn = rest.match(/^([a-z-]+)\(/i);
    const insideSkip = stack.some((name) => SKIP_FN.has(name));
    if (fn) {
      const name = fn[1].toLowerCase();
      if (!insideSkip && COLOR_FN.test(rest)) {
        let depth = 0;
        let j = i;
        for (; j < value.length; j += 1) {
          if (value[j] === '(') depth += 1;
          else if (value[j] === ')') { depth -= 1; if (depth === 0) break; }
        }
        tokens.push({ start: i, end: j + 1, text: value.slice(i, j + 1) });
        i = j + 1;
        continue;
      }
      if (!insideSkip && name === 'var') {
        const m = rest.match(/^var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)/);
        if (m && colorVars.has(m[1])) {
          tokens.push({ start: i, end: i + m[0].length, text: m[0], varColor: colorVars.get(m[1]) });
          i += m[0].length;
          continue;
        }
      }
      stack.push(name);
      i += fn[0].length;
      continue;
    }
    const c = value[i];
    if (c === '(') { stack.push(''); i += 1; continue; }
    if (c === ')') { stack.pop(); i += 1; continue; }
    if (c === '"' || c === "'") {
      const close = value.indexOf(c, i + 1);
      i = close === -1 ? value.length : close + 1;
      continue;
    }
    if (!insideSkip) {
      const prev = i > 0 ? value[i - 1] : ' ';
      const boundary = !/[\w-]/.test(prev);
      const hex = rest.match(HEX);
      if (hex && c === '#') { tokens.push({ start: i, end: i + hex[0].length, text: hex[0] }); i += hex[0].length; continue; }
      const named = boundary && rest.match(NAMED);
      if (named) { tokens.push({ start: i, end: i + named[1].length, text: named[1] }); i += named[1].length; continue; }
    }
    i += 1;
  }
  return tokens;
}

function darkForToken(token, role, propName, segmentRole) {
  const color = token.varColor ?? classifyColor(token.text);
  if (!color) return null;
  let r = segmentRole ?? role;
  if (r === ROLE.CUSTOM) r = roleForCustomProp(propName, color);
  if (!r) return null;
  return darkTokenFor(r, color);
}

// A custom property that holds a shadow (--shadow-sm: 0 1px 2px rgba(0,0,0,.05)).
function isShadowValue(name, value) {
  if (/shadow|elevation|glow/i.test(name)) return true;
  const v = value.trim();
  return !PLAIN_COLOR.test(v) && !/gradient\(|\b(solid|dashed|dotted|double)\b/.test(v) && /\d(px|rem|em)\b/.test(v);
}

export function rewriteValue(value, prop, colorVars = NO_VARS) {
  let role = roleForProp(prop);
  if (role === ROLE.CUSTOM && isShadowValue(prop, value)) role = ROLE.SHADOW;
  if (!role) return { value, changes: [] };
  const tokens = findColorTokens(value, colorVars);
  if (!tokens.length) return { value, changes: [] };
  const segs = role === ROLE.SHADOW ? topLevelSegments(value) : null;
  const changes = [];
  let out = '';
  let last = 0;
  for (const t of tokens) {
    let segmentRole;
    if (segs) {
      const seg = segs.find(([s, e]) => t.start >= s && t.end <= e);
      const segText = seg ? value.slice(seg[0], seg[1]) : value;
      const color = t.varColor ?? classifyColor(t.text);
      if (prop.toLowerCase() !== 'filter' && isRingShadow(segText)) segmentRole = ROLE.BORDER;
      else if (color && color.alpha >= 0.9 && color.L >= 0.85) segmentRole = ROLE.BORDER;
      else segmentRole = null;
      if (!segmentRole) continue;
    }
    const dark = darkForToken(t, role, prop, segmentRole);
    if (!dark) continue;
    out += value.slice(last, t.start) + `light-dark(${t.text}, ${dark})`;
    last = t.end;
    changes.push({ from: t.text, dark });
  }
  out += value.slice(last);
  return { value: out, changes };
}

function ruleIsFixed(rule) {
  const first = rule.nodes?.[0];
  return first?.type === 'comment' && FIXED_MARK.test(first.text);
}

function declIsFixed(decl) {
  const next = decl.next();
  return next?.type === 'comment' && FIXED_MARK.test(next.text) && !String(next.raws.before || '').includes('\n');
}

// Rules that set their own color-scheme resolve light-dark() against it, so they
// are left alone.
function ruleSetsColorScheme(rule) {
  return rule.nodes?.some((n) => n.type === 'decl' && n.prop === 'color-scheme');
}

// Colour variables that keep one colour in both themes, such as brand fills
// (--color-primary) or a module's --navy. Where one is used as text or a border,
// it gets a dark value like a literal colour would.
const PLAIN_COLOR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?)\(.*\)|white|black)$/i;

function keptColorVars(root) {
  const vars = new Map();
  root.walkDecls(/^--/, (decl) => {
    const value = decl.value.trim();
    if (!PLAIN_COLOR.test(value)) return;
    const fixed = declIsFixed(decl) || ruleIsFixed(decl.parent);
    if (!fixed && rewriteValue(value, decl.prop).changes.length) return;
    const color = classifyColor(value);
    if (color) vars.set(decl.prop, color);
  });
  return vars;
}

let globalVars;
function globalColorVars() {
  globalVars ??= keptColorVars(postcss.parse(fs.readFileSync(GLOBAL_CSS, 'utf8')));
  return globalVars;
}

export function processCss(css, from = 'inline.css') {
  const root = postcss.parse(css, { from });
  const changes = [];
  // A leading theme: fixed comment opts the whole file out.
  if (root.first?.type === 'comment' && FIXED_MARK.test(root.first.text)) return { css, changes };
  const colorVars = new Map([...globalColorVars(), ...keptColorVars(root)]);
  root.walkDecls((decl) => {
    const rule = decl.parent;
    if (rule && (ruleIsFixed(rule) || ruleSetsColorScheme(rule))) return;
    if (declIsFixed(decl)) return;
    const { value, changes: c } = rewriteValue(decl.value, decl.prop, colorVars);
    if (!c.length) return;
    decl.value = value;
    for (const ch of c) changes.push({ line: decl.source?.start?.line, prop: decl.prop, ...ch });
  });
  return { css: root.toString(), changes };
}

// Inline React style objects: `color: '#5b6472'` -> `color: 'light-dark(#5b6472, var(--dk-text-2))'`.
// Only run this on files you have checked: chart data colours that end up in SVG
// attributes (fill="...") cannot take CSS functions.
const JS_STYLE_KEYS = {
  color: 'color',
  background: 'background',
  backgroundColor: 'background-color',
  backgroundImage: 'background-image',
  border: 'border',
  borderColor: 'border-color',
  borderTop: 'border-top',
  borderRight: 'border-right',
  borderBottom: 'border-bottom',
  borderLeft: 'border-left',
  borderTopColor: 'border-top-color',
  borderBottomColor: 'border-bottom-color',
  borderLeftColor: 'border-left-color',
  borderRightColor: 'border-right-color',
  outline: 'outline',
  outlineColor: 'outline-color',
  boxShadow: 'box-shadow',
  caretColor: 'caret-color',
};

export function processJs(source) {
  const changes = [];
  const re = new RegExp(`(\\b(${Object.keys(JS_STYLE_KEYS).join('|')})\\s*:\\s*)(['"\`])([^'"\`\\n]*)\\3`, 'g');
  const out = source.replace(re, (whole, head, key, quote, value, offset) => {
    const lineEnd = source.indexOf('\n', offset);
    const line = source.slice(offset, lineEnd === -1 ? undefined : lineEnd);
    if (FIXED_MARK.test(line)) return whole;
    const { value: next, changes: c } = rewriteValue(value, JS_STYLE_KEYS[key], globalColorVars());
    if (!c.length) return whole;
    for (const ch of c) changes.push({ line: source.slice(0, offset).split('\n').length, prop: key, ...ch });
    return `${head}${quote}${next}${quote}`;
  });
  return { source: out, changes };
}

export function listCssFiles(dir = FRONTEND) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listCssFiles(p));
    else if (ent.name.endsWith('.css')) out.push(p);
  }
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const verbose = args.includes('--verbose');
  const explicit = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));
  const files = explicit.length ? explicit : listCssFiles(FRONTEND);
  let total = 0;
  const perFile = [];
  if (args.includes('--js') && !explicit.length) {
    console.error('--js needs explicit file paths');
    process.exitCode = 2;
    return;
  }
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const isJs = /\.(jsx?|mjs)$/.test(file);
    if (isJs && !args.includes('--js')) continue;
    const { css: next, changes } = isJs
      ? (({ source, changes: c }) => ({ css: source, changes: c }))(processJs(text))
      : processCss(text, file);
    if (!changes.length) continue;
    total += changes.length;
    perFile.push([path.relative(FRONTEND, file), changes.length]);
    if (verbose) for (const ch of changes) console.log(`${path.relative(FRONTEND, file)}:${ch.line} ${ch.prop}: ${ch.from} -> ${ch.dark}`);
    if (write) fs.writeFileSync(file, next);
  }
  perFile.sort((a, b) => b[1] - a[1]);
  for (const [f, n] of perFile) console.log(`${String(n).padStart(5)}  ${f}`);
  console.log(`${write ? 'rewrote' : 'needs dark value'}: ${total} colour(s) in ${perFile.length} file(s)`);
  if (!write && total > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
