import React from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, Line, LineChart,
  ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { mountChartsPage } from './shared/ChartsPage.jsx';
import { fmtMil, fmtUsd, fmtUsdK, niceTicks } from './shared/chartData.js';

// Recharts draws SVG, so marks and text take CSS variables directly and follow the theme with no re-render.
const axisTick = { fill: 'var(--axis)', fontSize: 11 };
const grid = <CartesianGrid stroke="var(--grid)" strokeDasharray="0" vertical={false} />;

function Tip({ active, payload, label, render }) {
  if (!active || !payload?.length) return null;
  return <div className="tip">{render(payload[0].payload, label)}</div>;
}

function VesselType({ spec }) {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value)));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={spec.rows} margin={{ top: 22, right: 8, left: -12, bottom: 0 }}>
        {grid}
        <XAxis dataKey="name" tick={axisTick} axisLine={{ stroke: 'var(--grid)' }} tickLine={false} />
        <YAxis ticks={ticks} domain={[0, ticks.at(-1)]} tick={axisTick} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: 'var(--series-1-soft)' }} content={<Tip render={(r) => (<><b>{r.name}</b>{r.value} trades</>)} />} />
        <Bar dataKey="value" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={56}>
          <LabelList dataKey="value" position="top" fill="var(--ink)" fontSize={12} fontWeight={600} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function AvgHire({ spec }) {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value)), 3);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={spec.rows} layout="vertical" margin={{ top: 4, right: 92, left: 8, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid)" horizontal={false} />
        <XAxis type="number" ticks={ticks} domain={[0, ticks.at(-1)]} tickFormatter={fmtUsdK} tick={axisTick} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" width={64} tick={{ ...axisTick, fill: 'var(--ink)', fontSize: 12 }} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ fill: 'var(--series-1-soft)' }} content={<Tip render={(r) => (<><b>{r.name}</b>{fmtUsd(r.value)}/day</>)} />} />
        <Bar dataKey="value" fill="var(--series-1)" radius={[0, 4, 4, 0]} barSize={22}>
          <LabelList dataKey="value" position="right" formatter={(v) => `${fmtUsd(v)}/day`} fill="var(--ink)" fontSize={12} fontWeight={600} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function Revenue({ spec }) {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value ?? 0)), 4);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={spec.rows} margin={{ top: 12, right: 16, left: -6, bottom: 0 }}>
        <defs>
          <linearGradient id="rc-rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        {grid}
        <XAxis dataKey="name" tick={axisTick} axisLine={{ stroke: 'var(--grid)' }} tickLine={false} />
        <YAxis ticks={ticks} domain={[0, ticks.at(-1)]} tickFormatter={(v) => `$${v}m`} tick={axisTick} axisLine={false} tickLine={false} />
        <Tooltip content={<Tip render={(r) => (<><b>{r.name}</b>{r.value == null ? 'No completed trades yet' : fmtMil(r.value)}</>)} />} />
        <Area dataKey="value" stroke="var(--series-1)" strokeWidth={2.5} fill="url(#rc-rev)" connectNulls={false}
          dot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--card)', strokeWidth: 2 }} activeDot={{ r: 6 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

function Sensitivity({ spec }) {
  const ys = spec.rows.map((r) => r.y);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys), 4);
  const base = spec.rows.find((r) => r.x === spec.baseX);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={spec.rows} margin={{ top: 16, right: 18, left: 4, bottom: 14 }}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey="x" type="number" domain={[525, 575]} ticks={[525, 535, 545, 555, 565, 575]} tick={axisTick}
          axisLine={{ stroke: 'var(--grid)' }} tickLine={false}
          label={{ value: spec.xLabel, position: 'insideBottom', offset: -10, fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis ticks={ticks} domain={[ticks[0], ticks.at(-1)]} tickFormatter={fmtUsdK} tick={axisTick} axisLine={false} tickLine={false} width={52} />
        <Tooltip content={<Tip render={(r) => (<><b>WS {r.x}</b>TCE {fmtUsd(r.y)}/day</>)} />} />
        <Line dataKey="y" stroke="var(--series-1)" strokeWidth={2.5} dot={{ r: 3, fill: 'var(--series-1)', strokeWidth: 0 }} activeDot={{ r: 6 }} />
        <ReferenceDot x={base.x} y={base.y} r={6} fill="var(--accent)" stroke="var(--card)" strokeWidth={2}
          label={{ value: `Base ${fmtUsd(base.y)}/day`, position: 'top', fill: 'var(--ink)', fontSize: 11, fontWeight: 600, offset: 10 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

mountChartsPage({
  option: 'A',
  lib: 'Recharts 3.11',
  note: 'React components that draw SVG. Colours come straight from the page tokens; keyboard arrows move the tooltip (accessibilityLayer, on by default).',
  charts: { VesselType, AvgHire, Revenue, Sensitivity },
});

