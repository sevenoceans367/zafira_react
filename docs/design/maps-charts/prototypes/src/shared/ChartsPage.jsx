import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AVG_HIRE, REVENUE, SENSITIVITY, VESSEL_TYPE } from './chartData.js';
import './charts.css';

// The theme attribute is set before React renders, not in an effect: child effects run before a
// parent's, so a chart that reads tokens in JS (ECharts) would otherwise read the previous theme.
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  return t;
}
function initialTheme() {
  const q = new URLSearchParams(location.search).get('theme');
  return applyTheme(q === 'dark' ? 'dark' : 'light');
}

function Card({ spec, id, children, foot }) {
  return (
    <section className="card" data-chart={id}>
      <div>
        <h2>{spec.title}</h2>
        <div className="sub">{spec.sub}</div>
      </div>
      <div className="plot">{children}</div>
      {foot ? <div className="foot">{foot}</div> : null}
    </section>
  );
}

/** Same page for every option: four cards, a theme switch, one note line. */
function ChartsPage({ option, lib, note, charts }) {
  const [theme, setTheme] = useState(initialTheme);
  const { VesselType, AvgHire, Revenue, Sensitivity } = charts;
  return (
    <div className="shell">
      <header className="head">
        <div>
          <span className="tag">C1 · Option {option}</span>
          <h1>{lib}</h1>
          <p>{note}</p>
        </div>
        <div className="seg" role="group" aria-label="Theme">
          {['light', 'dark'].map((t) => (
            <button key={t} type="button" aria-pressed={theme === t} onClick={() => setTheme(applyTheme(t))}>
              {t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </header>
      <div className="grid">
        <Card spec={VESSEL_TYPE} id="vessel-type"><VesselType spec={VESSEL_TYPE} theme={theme} /></Card>
        <Card spec={AVG_HIRE} id="avg-hire"><AvgHire spec={AVG_HIRE} theme={theme} /></Card>
        <Card spec={REVENUE} id="revenue" foot="Q3 and Q4 have no completed trades yet."><Revenue spec={REVENUE} theme={theme} /></Card>
        <Card spec={SENSITIVITY} id="sensitivity" foot="Orange point: the estimate as saved."><Sensitivity spec={SENSITIVITY} theme={theme} /></Card>
      </div>
    </div>
  );
}

export function mountChartsPage(props) {
  createRoot(document.getElementById('root')).render(<ChartsPage {...props} />);
}

/** Current token values, for libraries that cannot read CSS variables (canvas or JS-built options). */
export function readTokens() {
  const s = getComputedStyle(document.documentElement);
  const v = (n) => s.getPropertyValue(n).trim();
  return {
    ink: v('--ink'), muted: v('--muted'), axis: v('--axis'), grid: v('--grid'), card: v('--card'),
    series1: v('--series-1'), series1Soft: v('--series-1-soft'), accent: v('--accent'),
    tipBg: v('--tip-bg'), tipInk: v('--tip-ink'), tipLine: v('--tip-line'),
    font: v('--font'),
  };
}
