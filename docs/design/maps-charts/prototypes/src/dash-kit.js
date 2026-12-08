// A small SVG chart kit for the C2 and C3 mockups (the approach C1 recommends).
// Colours are CSS variables, so a theme or palette switch needs no redraw.
// Every chart: one tab stop, arrow keys walk the marks, the same tooltip for mouse and keyboard.

const NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
export function h(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  kids.flat().forEach((c) => c != null && n.append(c.nodeType ? c : document.createTextNode(String(c))));
  return n;
}

let tipNode;
function tip() {
  if (!tipNode) { tipNode = h('div', { class: 'kit-tip', role: 'status', 'aria-live': 'polite' }); document.body.append(tipNode); }
  return tipNode;
}
export function showTip(anchorRect, lines) {
  const t = tip();
  t.replaceChildren(...lines.map((l, i) => h(i === 0 ? 'b' : 'span', {}, l)));
  t.style.display = 'block';
  const r = t.getBoundingClientRect();
  let x = anchorRect.left + anchorRect.width / 2 - r.width / 2;
  let y = anchorRect.top - r.height - 10;
  if (y < 8) y = anchorRect.bottom + 10;
  x = Math.max(8, Math.min(window.innerWidth - r.width - 8, x));
  t.style.transform = `translate(${Math.round(x + window.scrollX)}px, ${Math.round(y + window.scrollY)}px)`;
}
export function hideTip() { if (tipNode) tipNode.style.display = 'none'; }

export const scale = (d0, d1, r0, r1) => (v) => (d1 === d0 ? r0 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));

/** Rounded ticks: 1, 2, 2.5 or 5 times a power of ten. */
export function ticks(min, max, target = 4) {
  if (max === min) max = min + 1;
  const raw = (max - min) / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || 10 * pow;
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

/**
 * Mount a chart: measures the box, draws on resize, owns hover + keyboard.
 * draw({ svg, w, h }) returns marks: [{ node, rect: () => DOMRect, lines: [title, ...] }]
 */
export function mount(container, { label, height, draw }) {
  container.classList.add('kit-box');
  if (height) container.style.height = `${height}px`;
  let marks = [];
  let active = -1;
  const svg = el('svg', { role: 'group', 'aria-label': label, tabindex: '0', class: 'kit-svg' });
  container.replaceChildren(svg);
  const setActive = (i, fromKey) => {
    marks.forEach((m, j) => m.node.classList.toggle('is-active', j === i));
    container.classList.toggle('has-active', i >= 0);
    active = i;
    if (i >= 0 && marks[i]) showTip(marks[i].rect(), marks[i].lines);
    else hideTip();
    if (fromKey && i >= 0) marks[i].onKey?.();
  };
  const render = () => {
    const w = Math.max(10, Math.floor(container.clientWidth));
    const hh = Math.max(10, Math.floor(container.clientHeight));
    if (w < 160) return; // not laid out yet; the resize observer draws once it has a real width
    svg.setAttribute('width', w); svg.setAttribute('height', hh); svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    svg.replaceChildren();
    marks = draw({ svg, w, h: hh }) || [];
    marks.forEach((m, i) => {
      const hit = m.hit || m.node;
      hit.addEventListener('pointerenter', () => setActive(i));
      hit.addEventListener('pointerleave', () => setActive(-1));
      if (m.onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', m.onClick); }
    });
    if (active >= marks.length) active = -1;
  };
  svg.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step && marks.length) { e.preventDefault(); setActive(active < 0 ? 0 : (active + step + marks.length) % marks.length, true); }
    else if (e.key === 'Escape') setActive(-1);
    else if (e.key === 'Enter' && active >= 0) marks[active].onClick?.();
  });
  svg.addEventListener('focus', () => { if (active < 0 && marks.length) setActive(0, true); });
  svg.addEventListener('blur', () => setActive(-1));
  svg.addEventListener('pointerleave', () => setActive(-1));
  new ResizeObserver(() => render()).observe(container);
  render();
  return { rerender: render };
}

const txt = (parent, x, y, s, cls, anchor = 'start') => { const t = el('text', { x, y, class: cls, 'text-anchor': anchor }, parent); t.textContent = s; return t; };
const rectOf = (node) => () => node.getBoundingClientRect();

/** Rounded data end: a bar with 4px radius on the end away from the baseline, square at the baseline. */
function barPath(x, y, w, hgt, r, dir = 'up') {
  r = Math.max(0, Math.min(r, w / 2, hgt));
  if (dir === 'up') return `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`;
  if (dir === 'down') return `M${x},${y}V${y + hgt - r}Q${x},${y + hgt} ${x + r},${y + hgt}H${x + w - r}Q${x + w},${y + hgt} ${x + w},${y + hgt - r}V${y}Z`;
  if (dir === 'right') return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt - r}Q${x + w},${y + hgt} ${x + w - r},${y + hgt}H${x}Z`;
  return `M${x + w},${y}H${x + r}Q${x},${y} ${x},${y + r}V${y + hgt - r}Q${x},${y + hgt} ${x + r},${y + hgt}H${x + w}Z`; // left
}

/**
 * Columns over categories, stacked when several series. series: [{ key, label, color, values }]
 * opts: tick(v), tip(catIndex, seriesIndex) -> lines, highlight (category index), ghost (values drawn behind, e.g. last year)
 */
export function columns(container, { label, height = 220, categories, series, tick, tip, highlight = -1, ghost, ghostLabel, onPick }) {
  return mount(container, {
    label, height,
    draw: ({ svg, w, h: hh }) => {
      const pad = { l: 46, r: 8, t: 10, b: 24 };
      const totals = categories.map((_, i) => series.reduce((s, se) => s + (se.values[i] || 0), 0));
      const max = Math.max(...totals, ...(ghost || [0]));
      const tk = ticks(0, max * 1.04, 4);
      const y = scale(0, tk[tk.length - 1], hh - pad.b, pad.t);
      const band = (w - pad.l - pad.r) / categories.length;
      const bw = Math.min(34, band * 0.56);
      const g = el('g', {}, svg);
      tk.forEach((v) => { el('line', { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v), class: v === 0 ? 'k-base' : 'k-grid' }, g); txt(g, pad.l - 8, y(v) + 4, tick(v), 'k-tick', 'end'); });
      const marks = [];
      categories.forEach((c, i) => {
        const cx = pad.l + band * i + band / 2;
        txt(g, cx, hh - 6, c, `k-tick${i === highlight ? ' k-tick-strong' : ''}`, 'middle');
        if (ghost && ghost[i] != null) el('path', { d: barPath(cx - bw / 2 - 4, y(ghost[i]), bw + 8, y(0) - y(ghost[i]), 4), class: 'k-ghost' }, g);
        let acc = 0;
        const col = el('g', { class: 'k-col' }, g);
        series.forEach((se, si) => {
          const v = se.values[i] || 0;
          if (!v) return;
          const top = y(acc + v); const bot = y(acc);
          const isTop = series.slice(si + 1).every((s2) => !(s2.values[i] || 0));
          const gap = acc > 0 ? 2 : 0; // 2px surface gap between stacked fills
          el('path', { d: isTop ? barPath(cx - bw / 2, top, bw, Math.max(0, bot - top - gap), 4) : `M${cx - bw / 2},${top}h${bw}v${Math.max(0, bot - top - gap)}h${-bw}Z`, style: `fill:${se.color}`, 'data-s': se.key }, col);
          acc += v;
        });
        const hit = el('rect', { x: cx - band / 2, y: pad.t, width: band, height: hh - pad.t - pad.b, class: 'k-hit' }, g);
        marks.push({ node: col, hit, rect: rectOf(col), lines: tip(i), onClick: onPick ? () => onPick(i) : null });
      });
      return marks;
    },
  });
}

/** Horizontal ranked bars with the value at the bar end. rows: [{ label, value, color?, note? }] */
export function hbars(container, { label, rows, fmt, tip, color = 'var(--c-single)', rowH = 30, labelW = 150, max, prev, onPick, highlightKey }) {
  const hh = rows.length * rowH + 6;
  return mount(container, {
    label, height: hh,
    draw: ({ svg, w }) => {
      const m = max ?? Math.max(...rows.map((r) => r.value), ...(prev ? rows.map((r) => r.prev || 0) : [0]));
      const valW = 92;
      const x = scale(0, m, labelW, w - valW);
      const g = el('g', {}, svg);
      el('line', { x1: labelW, x2: labelW, y1: 0, y2: hh - 4, class: 'k-base' }, g);
      return rows.map((r, i) => {
        const yy = i * rowH + 4;
        const bh = Math.min(16, rowH - 12);
        const row = el('g', { class: 'k-row' }, g);
        txt(row, 0, yy + bh / 2 + 4.5, r.label, `k-label${highlightKey && r.key === highlightKey ? ' k-label-strong' : ''}`);
        if (prev && r.prev) el('line', { x1: x(r.prev), x2: x(r.prev), y1: yy - 3, y2: yy + bh + 3, class: 'k-prev' }, row);
        const bw = Math.max(2, x(r.value) - labelW);
        el('path', { d: barPath(labelW, yy, bw, bh, 4, 'right'), style: `fill:${r.color || color}`, 'data-s': r.s || 'single' }, row);
        txt(row, labelW + bw + 8, yy + bh / 2 + 4.5, fmt(r.value), 'k-value k-halo');
        const hit = el('rect', { x: 0, y: yy - 6, width: w, height: rowH, class: 'k-hit' }, row);
        return { node: row, hit, rect: rectOf(row.querySelector('path')), lines: tip ? tip(r, i) : [r.label, fmt(r.value)], onClick: onPick ? () => onPick(r, i) : null };
      });
    },
  });
}

/** Lines over categories; the last point of each series gets a direct label. series: [{ label, color, values, dashed?, faint? }] */
export function lines(container, { label, height = 220, categories, series, tick, tip, yMin, yMax, endLabels = true, band, highlightLast = false }) {
  return mount(container, {
    label, height,
    draw: ({ svg, w, h: hh }) => {
      const pad = { l: 56, r: endLabels ? 92 : 12, t: 12, b: 24 };
      const all = series.flatMap((s) => s.values.filter((v) => v != null));
      const lo = yMin ?? Math.min(...all) * 0.97; const hi = yMax ?? Math.max(...all) * 1.02;
      const tk = ticks(lo, hi, 4);
      const y = scale(tk[0], tk[tk.length - 1], hh - pad.b, pad.t);
      const x = scale(0, categories.length - 1, pad.l + 6, w - pad.r);
      const g = el('g', {}, svg);
      tk.forEach((v, i) => { el('line', { x1: pad.l, x2: w - pad.r, y1: y(v), y2: y(v), class: i === 0 ? 'k-base' : 'k-grid' }, g); txt(g, pad.l - 8, y(v) + 4, tick(v), 'k-tick', 'end'); });
      categories.forEach((c, i) => { if (categories.length <= 12 || i % 2 === 0) txt(g, x(i), hh - 6, c, 'k-tick', 'middle'); });
      if (band) el('rect', { x: x(band[0]) - 6, y: pad.t, width: x(band[1]) - x(band[0]) + 12, height: hh - pad.t - pad.b, class: 'k-band' }, g);
      series.forEach((s) => {
        const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
        el('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(''), class: `k-line${s.dashed ? ' k-dashed' : ''}${s.faint ? ' k-faint' : ''}`, style: `stroke:${s.color}`, 'data-s': s.key || s.label }, g);
        const last = pts[pts.length - 1];
        if (last) {
          el('circle', { cx: last[0], cy: last[1], r: highlightLast && !s.faint ? 5 : 4, class: 'k-dot', style: `fill:${s.color}` }, g);
          if (endLabels) txt(g, last[0] + 10, last[1] + 4, s.label, s.faint ? 'k-endlabel k-endlabel-faint' : 'k-endlabel');
        }
      });
      const marks = [];
      const cross = el('line', { y1: pad.t, y2: hh - pad.b, class: 'k-cross' }, g);
      categories.forEach((c, i) => {
        const vals = series.map((s) => s.values[i]);
        if (vals.every((v) => v == null)) return;
        const hit = el('rect', { x: x(i) - (w - pad.l - pad.r) / categories.length / 2, y: pad.t, width: (w - pad.l - pad.r) / categories.length, height: hh - pad.t - pad.b, class: 'k-hit' }, g);
        const node = el('g', { class: 'k-pt' }, g);
        series.forEach((s) => { if (s.values[i] != null) el('circle', { cx: x(i), cy: y(s.values[i]), r: 4.5, class: 'k-ring', style: `fill:${s.color}` }, node); });
        node.addEventListener('mouseenter', () => {});
        marks.push({ node, hit, rect: rectOf(node), lines: tip(i), onKey: () => {} });
        hit.addEventListener('pointerenter', () => { cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.classList.add('on'); });
        hit.addEventListener('pointerleave', () => cross.classList.remove('on'));
      });
      return marks;
    },
  });
}

/** Tiny trend line for tiles. Not interactive: the tile states the number. */
export function spark(container, values, { color = 'var(--c-single)', height = 36, prev } = {}) {
  container.classList.add('kit-spark');
  const w = 120; const hh = height;
  const all = values.concat(prev || []).filter((v) => v != null);
  const lo = Math.min(...all); const hi = Math.max(...all);
  const x = scale(0, values.length - 1, 2, w - 4); const y = scale(lo, hi === lo ? lo + 1 : hi, hh - 3, 3);
  const svg = el('svg', { viewBox: `0 0 ${w} ${hh}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', class: 'kit-spark-svg' });
  if (prev) el('path', { d: prev.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(''), class: 'k-spark-prev' }, svg);
  el('path', { d: values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(''), class: 'k-spark', style: `stroke:${color}` }, svg);
  container.replaceChildren(svg);
}

/** 100% segmented bar with labels in or under each segment. parts: [{ label, value, color }] */
export function segbar(container, { label, parts, fmt, height = 22, tip }) {
  return mount(container, {
    label, height,
    draw: ({ svg, w }) => {
      const total = parts.reduce((s, p) => s + p.value, 0) || 1;
      let x0 = 0;
      const g = el('g', {}, svg);
      return parts.map((p, i) => {
        const pw = (p.value / total) * w;
        const node = el('g', {}, g);
        const gap = i < parts.length - 1 ? 2 : 0;
        el('rect', { x: x0, y: 0, width: Math.max(0, pw - gap), height: 20, rx: i === 0 || i === parts.length - 1 ? 4 : 0, style: `fill:${p.color}`, 'data-s': p.key || p.label }, node);
        const hit = el('rect', { x: x0, y: 0, width: pw, height, class: 'k-hit' }, node);
        x0 += pw;
        return { node, hit, rect: rectOf(node.firstChild), lines: tip ? tip(p, total) : [p.label, fmt(p.value, total)] };
      });
    },
  });
}

/** Bars either side of zero. rows: [{ label, value }] */
export function diverging(container, { label, rows, fmt, tip, pos = 'var(--c-pos)', neg = 'var(--c-neg)', rowH = 26, labelW = 132, signs = true }) {
  const hh = rows.length * rowH + 8;
  return mount(container, {
    label, height: hh,
    draw: ({ svg, w }) => {
      const m = Math.max(...rows.map((r) => Math.abs(r.value))) * 1.1;
      const mid = labelW + (w - labelW) / 2;
      const x = scale(-m, m, labelW + 60, w - 60);
      const g = el('g', {}, svg);
      el('line', { x1: x(0), x2: x(0), y1: 0, y2: hh, class: 'k-base' }, g);
      return rows.map((r, i) => {
        const yy = i * rowH + 6; const bh = 12;
        const row = el('g', {}, g);
        txt(row, 0, yy + 10, r.label, 'k-label');
        const up = r.value >= 0;
        const x1 = x(Math.min(0, r.value)); const bw = Math.max(2, Math.abs(x(r.value) - x(0)));
        el('path', { d: barPath(x1, yy, bw, bh, 4, up ? 'right' : 'left'), style: `fill:${up ? pos : neg}` }, row);
        const s = `${signs ? (up ? '▲ ' : '▼ ') : ''}${fmt(r.value)}`;
        txt(row, up ? x(r.value) + 6 : x(r.value) - 6, yy + 10, s, `k-value ${up ? 'k-up' : 'k-down'}`, up ? 'start' : 'end');
        const hit = el('rect', { x: 0, y: yy - 6, width: w, height: rowH, class: 'k-hit' }, row);
        void mid;
        return { node: row, hit, rect: rectOf(row.querySelector('path')), lines: tip ? tip(r) : [r.label, fmt(r.value)] };
      });
    },
  });
}

/** Theme switch shared by every page: Light / Dark, remembered per viewer when storage works. */
export function themeSwitch(root = document.documentElement) {
  let saved = null;
  try { saved = new URLSearchParams(location.search).get('theme') || localStorage.getItem('v5-mock-theme'); } catch { /* storage blocked */ }
  if (saved) root.dataset.theme = saved;
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Theme' });
  ['light', 'dark'].forEach((t) => {
    const b = h('button', { type: 'button', 'aria-pressed': String((root.dataset.theme || 'light') === t), text: t === 'light' ? 'Light' : 'Dark' });
    b.addEventListener('click', () => {
      root.dataset.theme = t;
      try { localStorage.setItem('v5-mock-theme', t); } catch { /* storage blocked */ }
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    seg.append(b);
  });
  return seg;
}

/** Segmented control helper. options: [{ key, label }] */
export function segmented(label, options, value, onChange) {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  options.forEach((o) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(o.key === value), text: o.label });
    b.addEventListener('click', () => { seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); onChange(o.key); });
    seg.append(b);
  });
  return seg;
}

/** Legend whose items highlight their series across one card on hover or focus. items: [{ key, label, color, cls }] */
export function legendFor(scope, items) {
  const box = h('div', { class: 'legend legend-live' });
  items.forEach((i) => {
    const b = h('button', { type: 'button', class: 'lg-item', 'data-s': i.key }, h('i', { class: i.cls || '', style: i.color ? `background:${i.color}` : null }), i.label);
    const on = () => {
      const card = scope() || box.parentElement;
      card.querySelectorAll('[data-s]').forEach((m) => { if (m.classList.contains('lg-item')) return; const hit = m.getAttribute('data-s') === i.key; m.classList.toggle('is-dim', !hit); m.classList.toggle('is-lit', hit); });
      box.querySelectorAll('.lg-item').forEach((x) => x.classList.toggle('is-dim', x !== b));
    };
    const off = () => {
      const card = scope() || box.parentElement;
      card.querySelectorAll('.is-dim, .is-lit').forEach((m) => m.classList.remove('is-dim', 'is-lit'));
    };
    b.addEventListener('pointerenter', on); b.addEventListener('pointerleave', off);
    b.addEventListener('focus', on); b.addEventListener('blur', off);
    box.append(b);
  });
  return box;
}
