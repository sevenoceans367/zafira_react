import React, { useLayoutEffect, useRef, useState } from 'react';

// A small in-house chart kit: plain SVG, colours from CSS tokens, one tab stop per chart,
// arrow keys move between marks, and the same tooltip for mouse and keyboard.

export function useSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);

/** Chart frame: measures its box, renders an SVG, and owns tooltip + roving keyboard focus. */
export function Frame({ label, marks, children }) {
  const [ref, { w, h }] = useSize();
  const [active, setActive] = useState(null);
  const onKey = (e) => {
    if (!marks.length) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step) {
      e.preventDefault();
      setActive((i) => (i == null ? 0 : (i + step + marks.length) % marks.length));
    } else if (e.key === 'Escape') setActive(null);
  };
  const tip = active != null ? marks[active] : null;
  return (
    <div ref={ref} style={{ position: 'absolute', inset: 0 }}>
      {w > 0 ? (
        <svg width={w} height={h} role="group" aria-label={label} tabIndex={0} className="sk"
          onKeyDown={onKey} onFocus={() => setActive((i) => i ?? 0)} onBlur={() => setActive(null)}
          onMouseLeave={() => setActive(null)} style={{ display: 'block', outline: 'none', overflow: 'visible' }}>
          {children({ w, h, active, setActive })}
        </svg>
      ) : null}
      {tip ? (
        <div className="tip" role="status" style={{ position: 'absolute', left: Math.min(Math.max(tip.x + 12, 0), w - 150), top: Math.max(tip.y - 52, 0) }}>
          <b>{tip.title}</b>{tip.text}
        </div>
      ) : null}
    </div>
  );
}

export const Text = ({ children, ...p }) => (
  <text fill="var(--axis)" fontSize={11} fontFamily="var(--font)" {...p}>{children}</text>
);

export function YGrid({ ticks, y, x0, x1, fmt = String }) {
  return ticks.map((t) => (
    <g key={t}>
      <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke="var(--grid)" />
      <Text x={x0 - 8} y={y(t) + 4} textAnchor="end">{fmt(t)}</Text>
    </g>
  ));
}

export function XGrid({ ticks, x, y0, y1, fmt = String }) {
  return ticks.map((t) => (
    <g key={t}>
      <line x1={x(t)} x2={x(t)} y1={y0} y2={y1} stroke="var(--grid)" />
      <Text x={x(t)} y={y1 + 16} textAnchor="middle">{fmt(t)}</Text>
    </g>
  ));
}

/** Rounded-top bar as a path, so only the outer corners are rounded. */
export function barPath(x, y, w, h, r, dir = 'up') {
  r = Math.min(r, w / 2, h / 2);
  if (h <= 0 || w <= 0) return '';
  if (dir === 'up') {
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}
