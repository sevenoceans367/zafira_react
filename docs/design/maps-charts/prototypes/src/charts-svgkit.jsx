import React from 'react';
import { mountChartsPage } from './shared/ChartsPage.jsx';
import { fmtMil, fmtUsd, fmtUsdK, niceTicks } from './shared/chartData.js';
import { Frame, Text, XGrid, YGrid, barPath, scale } from './svgkit/kit.jsx';

function Bars({ spec, horizontal }) {
  const max = Math.max(...spec.rows.map((r) => r.value));
  const ticks = niceTicks(0, max, horizontal ? 3 : 5);
  const m = horizontal ? { l: 72, r: 100, t: 8, b: 26 } : { l: 36, r: 8, t: 24, b: 26 };
  const [box, setBox] = React.useState({ w: 0, h: 0 });
  const geo = (w, h) => {
    if (horizontal) {
      const x = scale(0, ticks.at(-1), m.l, w - m.r);
      const band = (h - m.t - m.b) / spec.rows.length;
      return { x, band, marks: spec.rows.map((r, i) => ({ x: x(r.value), y: m.t + band * (i + 0.5), title: r.name, text: `${fmtUsd(r.value)}/day` })) };
    }
    const y = scale(0, ticks.at(-1), h - m.b, m.t);
    const band = (w - m.l - m.r) / spec.rows.length;
    return { y, band, marks: spec.rows.map((r, i) => ({ x: m.l + band * (i + 0.5), y: y(r.value), title: r.name, text: `${r.value} trades` })) };
  };
  const marks = box.w ? geo(box.w, box.h).marks : [];
  return (
    <Frame label={`${spec.title}: ${spec.rows.map((r) => `${r.name} ${horizontal ? fmtUsd(r.value) : r.value}`).join(', ')}`} marks={marks}>
      {({ w, h, active, setActive }) => {
        if (w !== box.w || h !== box.h) queueMicrotask(() => setBox({ w, h }));
        const g = geo(w, h);
        if (horizontal) {
          const bh = 22;
          return (
            <>
              <XGrid ticks={ticks} x={g.x} y0={m.t} y1={h - m.b} fmt={fmtUsdK} />
              {spec.rows.map((r, i) => {
                const cy = m.t + g.band * (i + 0.5);
                return (
                  <g key={r.name} onMouseEnter={() => setActive(i)}>
                    <rect x={m.l} y={m.t + g.band * i} width={w - m.l - m.r} height={g.band} fill={active === i ? 'var(--series-1-soft)' : 'transparent'} />
                    <Text x={m.l - 10} y={cy + 4} textAnchor="end" fill="var(--ink)" fontSize={12}>{r.name}</Text>
                    <path d={barPath(m.l, cy - bh / 2, g.x(r.value) - m.l, bh, 4, 'right')} fill="var(--series-1)" />
                    <Text x={g.x(r.value) + 8} y={cy + 4} fill="var(--ink)" fontSize={12} fontWeight={600}>{`${fmtUsd(r.value)}/day`}</Text>
                  </g>
                );
              })}
            </>
          );
        }
        const bw = Math.min(56, g.band * 0.5);
        return (
          <>
            <YGrid ticks={ticks} y={g.y} x0={m.l} x1={w - m.r} />
            {spec.rows.map((r, i) => {
              const cx = m.l + g.band * (i + 0.5);
              return (
                <g key={r.name} onMouseEnter={() => setActive(i)}>
                  <rect x={cx - g.band / 2} y={m.t} width={g.band} height={h - m.t - m.b} fill={active === i ? 'var(--series-1-soft)' : 'transparent'} />
                  <path d={barPath(cx - bw / 2, g.y(r.value), bw, g.y(0) - g.y(r.value), 4)} fill="var(--series-1)" />
                  <Text x={cx} y={g.y(r.value) - 7} textAnchor="middle" fill="var(--ink)" fontSize={12} fontWeight={600}>{r.value}</Text>
                  <Text x={cx} y={h - m.b + 17} textAnchor="middle">{r.name}</Text>
                </g>
              );
            })}
          </>
        );
      }}
    </Frame>
  );
}

function Revenue({ spec }) {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value ?? 0)), 4);
  const m = { l: 44, r: 16, t: 14, b: 26 };
  const [box, setBox] = React.useState({ w: 0, h: 0 });
  const geo = (w, h) => {
    const x = (i) => m.l + (i * (w - m.l - m.r)) / (spec.rows.length - 1);
    const y = scale(0, ticks.at(-1), h - m.b, m.t);
    return { x, y };
  };
  const marks = box.w ? spec.rows.map((r, i) => {
    const g = geo(box.w, box.h);
    return { x: g.x(i), y: r.value == null ? g.y(0) : g.y(r.value), title: r.name, text: r.value == null ? 'No completed trades yet' : fmtMil(r.value) };
  }) : [];
  return (
    <Frame label={`${spec.title}: ${spec.rows.map((r) => `${r.name} ${r.value == null ? 'no data' : fmtMil(r.value)}`).join(', ')}`} marks={marks}>
      {({ w, h, active, setActive }) => {
        if (w !== box.w || h !== box.h) queueMicrotask(() => setBox({ w, h }));
        const { x, y } = geo(w, h);
        const pts = spec.rows.map((r, i) => (r.value == null ? null : [x(i), y(r.value)])).filter(Boolean);
        const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join('');
        const area = `${line}L${pts.at(-1)[0]},${y(0)}L${pts[0][0]},${y(0)}Z`;
        return (
          <>
            <defs>
              <linearGradient id="sk-rev" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
                <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YGrid ticks={ticks} y={y} x0={m.l} x1={w - m.r} fmt={(v) => `$${v}m`} />
            {spec.rows.map((r, i) => (
              <g key={r.name} onMouseEnter={() => setActive(i)}>
                <rect x={x(i) - 30} y={m.t} width={60} height={h - m.t - m.b} fill="transparent" />
                {active === i ? <line x1={x(i)} x2={x(i)} y1={m.t} y2={h - m.b} stroke="var(--grid)" strokeWidth={2} /> : null}
                <Text x={x(i)} y={h - m.b + 17} textAnchor="middle">{r.name}</Text>
              </g>
            ))}
            <path d={area} fill="url(#sk-rev)" />
            <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2.5} strokeLinejoin="round" />
            {pts.map((p, i) => <circle key={p[0]} cx={p[0]} cy={p[1]} r={active === i ? 6 : 4.5} fill="var(--series-1)" stroke="var(--card)" strokeWidth={2} />)}
          </>
        );
      }}
    </Frame>
  );
}

function Sensitivity({ spec }) {
  const ys = spec.rows.map((r) => r.y);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys), 4);
  const m = { l: 58, r: 18, t: 30, b: 44 };
  const base = spec.rows.find((r) => r.x === spec.baseX);
  const [box, setBox] = React.useState({ w: 0, h: 0 });
  const geo = (w, h) => ({ x: scale(525, 575, m.l, w - m.r), y: scale(ticks[0], ticks.at(-1), h - m.b, m.t) });
  const marks = box.w ? spec.rows.map((r) => {
    const g = geo(box.w, box.h);
    return { x: g.x(r.x), y: g.y(r.y), title: `WS ${r.x}`, text: `TCE ${fmtUsd(r.y)}/day` };
  }) : [];
  return (
    <Frame label={`${spec.title}. TCE rises from ${fmtUsd(ys[0])} at WS 525 to ${fmtUsd(ys.at(-1))} at WS 575; base ${fmtUsd(base.y)} at WS 550.`} marks={marks}>
      {({ w, h, active, setActive }) => {
        if (w !== box.w || h !== box.h) queueMicrotask(() => setBox({ w, h }));
        const { x, y } = geo(w, h);
        const line = spec.rows.map((r, i) => `${i ? 'L' : 'M'}${x(r.x)},${y(r.y)}`).join('');
        return (
          <>
            <YGrid ticks={ticks} y={y} x0={m.l} x1={w - m.r} fmt={fmtUsdK} />
            {[525, 535, 545, 555, 565, 575].map((t) => <Text key={t} x={x(t)} y={h - m.b + 17} textAnchor="middle">{t}</Text>)}
            <Text x={(m.l + w - m.r) / 2} y={h - 6} textAnchor="middle" fill="var(--muted)">{spec.xLabel}</Text>
            <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2.5} strokeLinejoin="round" />
            {spec.rows.map((r, i) => (
              <g key={r.x} onMouseEnter={() => setActive(i)}>
                <rect x={x(r.x) - 12} y={m.t} width={24} height={h - m.t - m.b} fill="transparent" />
                <circle cx={x(r.x)} cy={y(r.y)} r={active === i ? 6 : 3} fill="var(--series-1)" />
              </g>
            ))}
            <circle cx={x(base.x)} cy={y(base.y)} r={6} fill="var(--accent)" stroke="var(--card)" strokeWidth={2} />
            <Text x={x(base.x)} y={y(base.y) - 14} textAnchor="middle" fill="var(--ink)" fontWeight={600}>{`Base ${fmtUsd(base.y)}/day`}</Text>
          </>
        );
      }}
    </Frame>
  );
}

mountChartsPage({
  option: 'C',
  lib: 'In-house SVG kit',
  note: 'About 250 lines of our own React + SVG, no chart dependency. Colours from page tokens; one tab stop per chart, arrow keys step through the marks with the same tooltip as the mouse.',
  charts: {
    VesselType: (p) => <Bars {...p} />,
    AvgHire: (p) => <Bars {...p} horizontal />,
    Revenue,
    Sensitivity,
  },
});

