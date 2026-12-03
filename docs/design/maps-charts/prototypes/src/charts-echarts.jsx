import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { AriaComponent, GridComponent, MarkPointComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { mountChartsPage, readTokens } from './shared/ChartsPage.jsx';
import { fmtMil, fmtUsd, fmtUsdK, niceTicks } from './shared/chartData.js';

// Tree-shaken ECharts: only the chart types and components these four charts use, SVG renderer.
echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, AriaComponent, MarkPointComponent, SVGRenderer]);

/** Minimal React wrapper. ECharts takes colours as JS values, so a theme change rebuilds the option from tokens. */
function EChart({ build, theme }) {
  const el = useRef(null);
  const chart = useRef(null);
  useEffect(() => {
    chart.current = echarts.init(el.current, null, { renderer: 'svg' });
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(el.current);
    return () => { ro.disconnect(); chart.current?.dispose(); };
  }, []);
  useEffect(() => {
    chart.current.setOption(build(readTokens()), true);
  }, [build, theme]);
  return <div ref={el} style={{ width: '100%', height: '100%' }} />;
}

const common = (t) => ({
  aria: { enabled: true },
  textStyle: { fontFamily: t.font, color: t.axis },
  tooltip: {
    backgroundColor: t.tipBg,
    borderColor: t.tipLine,
    textStyle: { color: t.tipInk, fontSize: 12, fontFamily: t.font },
    extraCssText: 'border-radius:8px;box-shadow:0 4px 14px rgba(16,24,40,.12);padding:7px 10px;',
  },
});
const axisCommon = (t) => ({
  axisLabel: { color: t.axis, fontSize: 11 },
  axisLine: { lineStyle: { color: t.grid } },
  axisTick: { show: false },
  splitLine: { lineStyle: { color: t.grid } },
});

const VesselTypeBuild = (spec) => (t) => {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value)));
  return {
    ...common(t),
    grid: { left: 36, right: 8, top: 26, bottom: 26 },
    tooltip: { ...common(t).tooltip, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: t.series1Soft } },
      formatter: (p) => `<b>${p[0].name}</b><br>${p[0].value} trades` },
    xAxis: { type: 'category', data: spec.rows.map((r) => r.name), ...axisCommon(t), splitLine: { show: false } },
    yAxis: { type: 'value', min: 0, max: ticks.at(-1), interval: ticks[1] - ticks[0], ...axisCommon(t), axisLine: { show: false } },
    series: [{ type: 'bar', data: spec.rows.map((r) => r.value), barMaxWidth: 56, itemStyle: { color: t.series1, borderRadius: [4, 4, 0, 0] },
      label: { show: true, position: 'top', color: t.ink, fontWeight: 600, fontSize: 12 } }],
  };
};

const AvgHireBuild = (spec) => (t) => {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value)), 3);
  return {
    ...common(t),
    grid: { left: 72, right: 100, top: 8, bottom: 24 },
    tooltip: { ...common(t).tooltip, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: t.series1Soft } },
      formatter: (p) => `<b>${p[0].name}</b><br>${fmtUsd(p[0].value)}/day` },
    xAxis: { type: 'value', min: 0, max: ticks.at(-1), interval: ticks[1] - ticks[0], ...axisCommon(t), axisLine: { show: false },
      axisLabel: { ...axisCommon(t).axisLabel, formatter: fmtUsdK } },
    yAxis: { type: 'category', inverse: true, data: spec.rows.map((r) => r.name), ...axisCommon(t),
      axisLabel: { color: t.ink, fontSize: 12 }, axisLine: { show: false }, splitLine: { show: false } },
    series: [{ type: 'bar', data: spec.rows.map((r) => r.value), barWidth: 22, itemStyle: { color: t.series1, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', color: t.ink, fontWeight: 600, fontSize: 12, formatter: (p) => `${fmtUsd(p.value)}/day` } }],
  };
};

const RevenueBuild = (spec) => (t) => {
  const ticks = niceTicks(0, Math.max(...spec.rows.map((r) => r.value ?? 0)), 4);
  return {
    ...common(t),
    grid: { left: 44, right: 16, top: 14, bottom: 26 },
    tooltip: { ...common(t).tooltip, trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: t.grid } },
      formatter: (p) => `<b>${p[0].name}</b><br>${p[0].value == null || p[0].value === '-' ? 'No completed trades yet' : fmtMil(p[0].value)}` },
    xAxis: { type: 'category', boundaryGap: false, data: spec.rows.map((r) => r.name), ...axisCommon(t), splitLine: { show: false } },
    yAxis: { type: 'value', min: 0, max: ticks.at(-1), interval: ticks[1] - ticks[0], ...axisCommon(t), axisLine: { show: false },
      axisLabel: { ...axisCommon(t).axisLabel, formatter: (v) => `$${v}m` } },
    series: [{
      type: 'line', data: spec.rows.map((r) => r.value ?? '-'), connectNulls: false, symbol: 'circle', symbolSize: 9,
      lineStyle: { color: t.series1, width: 2.5 }, itemStyle: { color: t.series1, borderColor: t.card, borderWidth: 2 },
      areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: t.series1Soft }, { offset: 1, color: 'rgba(0,0,0,0)' }]) },
    }],
  };
};

const SensitivityBuild = (spec) => (t) => {
  const ys = spec.rows.map((r) => r.y);
  const ticks = niceTicks(Math.min(...ys), Math.max(...ys), 4);
  const base = spec.rows.find((r) => r.x === spec.baseX);
  return {
    ...common(t),
    grid: { left: 58, right: 18, top: 30, bottom: 44 },
    tooltip: { ...common(t).tooltip, trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: t.grid } },
      formatter: (p) => `<b>WS ${p[0].value[0]}</b><br>TCE ${fmtUsd(p[0].value[1])}/day` },
    xAxis: { type: 'value', min: 525, max: 575, interval: 10, name: spec.xLabel, nameLocation: 'middle', nameGap: 28,
      nameTextStyle: { color: t.muted, fontSize: 11 }, ...axisCommon(t), splitLine: { show: false } },
    yAxis: { type: 'value', min: ticks[0], max: ticks.at(-1), interval: ticks[1] - ticks[0], ...axisCommon(t), axisLine: { show: false },
      axisLabel: { ...axisCommon(t).axisLabel, formatter: fmtUsdK } },
    series: [{
      type: 'line', data: spec.rows.map((r) => [r.x, r.y]), symbol: 'circle', symbolSize: 6,
      lineStyle: { color: t.series1, width: 2.5 }, itemStyle: { color: t.series1 },
      markPoint: {
        symbol: 'circle', symbolSize: 14,
        itemStyle: { color: t.accent, borderColor: t.card, borderWidth: 2 },
        label: { show: true, position: 'top', distance: 8, color: t.ink, fontWeight: 600, fontSize: 11, formatter: `Base ${fmtUsd(base.y)}/day` },
        data: [{ coord: [base.x, base.y] }],
      },
    }],
  };
};

const make = (builder) => function Chart({ spec, theme }) {
  const build = React.useMemo(() => builder(spec), [spec]);
  return <EChart build={build} theme={theme} />;
};

mountChartsPage({
  option: 'B',
  lib: 'Apache ECharts 6.1',
  note: 'A full charting engine, tree-shaken to two chart types and the SVG renderer. Colours are passed in as values, so a theme change rebuilds each chart. No keyboard navigation; aria adds a generated text description.',
  charts: { VesselType: make(VesselTypeBuild), AvgHire: make(AvgHireBuild), Revenue: make(RevenueBuild), Sensitivity: make(SensitivityBuild) },
});
