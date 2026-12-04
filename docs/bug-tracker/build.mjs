/**
 * Builds the parity tracker page from issues.json.
 *
 *   node docs/bug-tracker/build.mjs                 → writes docs/bug-tracker/index.html
 *   node docs/bug-tracker/build.mjs --fragment out  → also writes an artifact fragment (no <html>/<head>/<body>)
 *
 * Edit issues.json, then re-run. The page is static HTML; the inline script only filters.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, 'issues.json'), 'utf8'));
const REPO = 'https://github.com/sevenoceans367/zafira_react';
const FILED_LOG = `${REPO}/blob/2dd6cbe/docs/bug-tracker/index.html`;

const KINDS = [
  ['calc', 'Calculations'],
  ['wiring', 'Wiring & persistence'],
  ['route', 'Routes & actions'],
  ['bug', 'Bugs'],
];
const STATUS = { open: 'Open', pr: 'Fix in PR', owner: 'Owner decision', fixed: 'Fixed', kept: 'Kept (owner)', parked: 'Parked (owner)', duplicate: 'Duplicate' };
const SEV = { high: 'High', med: 'Medium', low: 'Low' };
const SEV_RANK = { high: 0, med: 1, low: 2 };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const linkPrs = (html) => html.replace(/PR #(\d+)/g, (m, n) => `<a href="${REPO}/pull/${n}">PR #${n}</a>`);

const issues = data.issues;
const count = (pred) => issues.filter(pred).length;
const stats = {
  total: issues.length,
  open: count((i) => i.status === 'open'),
  pr: count((i) => i.status === 'pr'),
  owner: count((i) => i.status === 'owner'),
  fixed: count((i) => i.status === 'fixed'),
  kept: count((i) => i.status === 'kept'),
  parked: count((i) => i.status === 'parked'),
  duplicate: count((i) => i.status === 'duplicate'),
  highOpen: count((i) => i.sev === 'high' && i.status === 'open'),
};

const prLinks = (prs) => prs.split(/[,\s]+/).filter(Boolean)
  .map((p) => `<a href="${REPO}/pull/${esc(p.replace('#', ''))}">${esc(p)}</a>`).join(' ');

function renderIssue(i) {
  // Fixed issues keep their PR list; `pr` alone means the fix is still in an open PR.
  const status = i.status === 'fixed'
    ? `<span class="status st-fixed">${STATUS.fixed}${i.pr ? ` ${prLinks(i.pr)}` : ''}</span>`
    : i.status === 'pr' && i.pr
    ? `<span class="status st-pr">${STATUS.pr} ${prLinks(i.pr)}</span>`
    : `<span class="status st-${i.status}">${STATUS[i.status]}</span>`;
  const partial = i.partial ? '<span class="partial">Partial</span>' : '';
  const notes = [i.auditSource && `Main 367b78c · ${esc(i.auditSource)}`, i.refs && linkPrs(esc(i.refs)), i.fixedIn && `Fixed: ${linkPrs(esc(i.fixedIn))}`, i.decision && `Decision: ${esc(i.decision)}`, i.partial && `Partial: ${esc(i.partial)}`].filter(Boolean).join(' · ');
  return `<article class="issue" id="${esc(i.id)}" data-status="${i.status}" data-kind="${i.kind}" data-sev="${i.sev}">
  <div class="issue-head"><a class="id" href="#${esc(i.id)}">${esc(i.id)}</a><span class="sev sev-${i.sev}">${SEV[i.sev]}</span><h4>${esc(i.title)}</h4>${partial}${status}</div>
  <dl class="cmp"><div><dt>Bainbridge Legacy</dt><dd>${esc(i.legacy)}</dd></div><div><dt>Zafira v5</dt><dd>${esc(i.modern)}</dd></div></dl>
  <p class="meta"><code>${esc(i.where)}</code>${notes ? `<span class="refs">${notes}</span>` : ''}</p>
</article>`;
}

function renderPage(p) {
  const list = issues.filter((i) => i.page === p.key);
  if (!list.length) return '';
  const groups = KINDS.map(([k, label]) => {
    const rows = list.filter((i) => i.kind === k).sort((a, b) => SEV_RANK[a.sev] - SEV_RANK[b.sev]);
    if (!rows.length) return '';
    return `<div class="kind-group" data-kind="${k}"><h3><span class="kind kind-${k}">${label}</span></h3>${rows.map(renderIssue).join('\n')}</div>`;
  }).join('\n');
  return `<section class="page" id="p-${p.key}">
<header class="page-head">
  <h2>${esc(p.name)} <span class="count" data-total="${list.length}">${list.length}</span></h2>
  <p class="path">${esc(p.path)}</p>
  <p class="src"><span>Modern</span> <code>${esc(p.modern)}</code></p>
  <p class="src"><span>Legacy</span> <code>${esc(p.legacy)}</code></p>
</header>
${groups}
</section>`;
}

const toc = data.pages
  .map((p) => [p, count((i) => i.page === p.key)])
  .filter(([, n]) => n)
  .map(([p, n]) => `<a href="#p-${p.key}" data-page="${p.key}">${esc(p.name)} <span>${n}</span></a>`)
  .join('');

const seg = (name, opts) => `<div class="seg" role="group" aria-label="${name}" data-filter="${name}">${opts
  .map(([v, l], idx) => `<button type="button" data-value="${v}" aria-pressed="${idx === 0}">${l}</button>`)
  .join('')}</div>`;

const css = `
:root {
  color-scheme: light;
  --paper: #faf7f2; --card: #ffffff; --card-2: #f4efe7; --ink: #1c1915; --muted: #5f594f; --line: #e4ddd2;
  --accent: #8a3b12;
  --high: #a8261a; --high-bg: #fbe5e1; --med: #8c5a06; --med-bg: #fbefd6; --low: #555b63; --low-bg: #eceef0;
  --open: #3d362d; --open-bg: #ebe5db; --pr: #17663a; --pr-bg: #dff2e6; --owner: #64409a; --owner-bg: #eee6f8; --fixed: #0f5f6b; --fixed-bg: #d9f0f2; --kept: #555b63; --kept-bg: #eceef0;
  --k-calc: #1f5fa8; --k-wiring: #8a3b12; --k-route: #17663a; --k-bug: #a8261a;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --paper: #161412; --card: #1f1c19; --card-2: #28241f; --ink: #eee9e1; --muted: #a9a195; --line: #37322b;
    --accent: #f0a77c;
    --high: #ff9a8b; --high-bg: #3b1f1b; --med: #f2c36b; --med-bg: #362a14; --low: #b4bac2; --low-bg: #2a2c30;
    --open: #e2dbcf; --open-bg: #312c26; --pr: #84d9a5; --pr-bg: #163222; --owner: #cdb0f5; --owner-bg: #2d2340; --fixed: #7fd3de; --fixed-bg: #12302f; --kept: #b4bac2; --kept-bg: #2a2c30;
    --k-calc: #8fbaf0; --k-wiring: #f0a77c; --k-route: #84d9a5; --k-bug: #ff9a8b;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --paper: #161412; --card: #1f1c19; --card-2: #28241f; --ink: #eee9e1; --muted: #a9a195; --line: #37322b;
  --accent: #f0a77c;
  --high: #ff9a8b; --high-bg: #3b1f1b; --med: #f2c36b; --med-bg: #362a14; --low: #b4bac2; --low-bg: #2a2c30;
  --open: #e2dbcf; --open-bg: #312c26; --pr: #84d9a5; --pr-bg: #163222; --owner: #cdb0f5; --owner-bg: #2d2340; --fixed: #7fd3de; --fixed-bg: #12302f; --kept: #b4bac2; --kept-bg: #2a2c30;
  --k-calc: #8fbaf0; --k-wiring: #f0a77c; --k-route: #84d9a5; --k-bug: #ff9a8b;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; background: var(--paper); color: var(--ink);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  padding: 0 max(16px, env(safe-area-inset-right)) 48px max(16px, env(safe-area-inset-left));
}
.wrap { max-width: 1040px; margin: 0 auto; }
a { color: var(--accent); }
code { font: 12.5px/1.45 ui-monospace, "Cascadia Mono", Consolas, monospace; overflow-wrap: anywhere; }
h1 { font: 600 30px/1.15 Georgia, "Iowan Old Style", serif; margin: 32px 0 6px; letter-spacing: -0.01em; }
.lede { color: var(--muted); margin: 0 0 4px; max-width: 72ch; }
.lede code { font-size: 12px; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin: 20px 0 16px; }
.stat { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
.stat b { display: block; font-size: 24px; line-height: 1.1; font-variant-numeric: tabular-nums; }
.stat span { color: var(--muted); font-size: 13px; }
.stat.s-open b { color: var(--open); } .stat.s-pr b { color: var(--pr); } .stat.s-owner b { color: var(--owner); } .stat.s-fixed b { color: var(--fixed); } .stat.s-high b { color: var(--high); }
.controls { position: sticky; top: 0; z-index: 2; background: var(--paper); padding: 10px 0; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.controls input { flex: 1 1 220px; min-width: 0; font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; }
.seg { display: inline-flex; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--card); }
.seg button { font: inherit; font-size: 13px; color: var(--muted); background: none; border: 0; border-right: 1px solid var(--line); padding: 6px 10px; cursor: pointer; }
.seg button:last-child { border-right: 0; }
.seg button[aria-pressed="true"] { background: var(--card-2); color: var(--ink); font-weight: 600; }
.shown { color: var(--muted); font-size: 13px; margin-left: auto; }
.toc { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 8px; }
.toc a { text-decoration: none; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 3px 10px; font-size: 13px; }
.toc a span { color: var(--muted); font-variant-numeric: tabular-nums; }
.toc a[hidden] { display: none; }
.page { background: var(--card); border: 1px solid var(--line); border-radius: 12px; margin: 18px 0; overflow: hidden; scroll-margin-top: 64px; }
.page-head { padding: 14px 16px 10px; border-bottom: 1px solid var(--line); background: var(--card-2); }
.page-head h2 { font: 600 19px/1.25 Georgia, "Iowan Old Style", serif; margin: 0 0 2px; }
.count { font: 600 12px/1 system-ui, sans-serif; color: var(--muted); background: var(--card); border: 1px solid var(--line); border-radius: 999px; padding: 2px 8px; vertical-align: 3px; }
.path { margin: 0 0 6px; color: var(--muted); font-size: 13px; }
.src { margin: 0; font-size: 12px; color: var(--muted); }
.src span { display: inline-block; width: 52px; font-weight: 600; }
.kind-group { padding: 4px 16px 8px; }
.kind-group h3 { margin: 12px 0 2px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; }
.kind-calc { color: var(--k-calc); } .kind-wiring { color: var(--k-wiring); } .kind-route { color: var(--k-route); } .kind-bug { color: var(--k-bug); }
.issue { border-top: 1px solid var(--line); padding: 12px 0; scroll-margin-top: 64px; }
.kind-group h3 + .issue { border-top: 0; }
.issue:target { background: var(--card-2); margin: 0 -16px; padding: 12px 16px; }
.issue-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
.issue-head h4 { flex: 1 1 260px; margin: 0; font-size: 15px; font-weight: 600; }
.id { font: 600 12.5px/1 ui-monospace, "Cascadia Mono", Consolas, monospace; color: var(--ink); text-decoration: none; min-width: 64px; }
.sev, .status { font-size: 12px; font-weight: 600; border-radius: 999px; padding: 2px 8px; white-space: nowrap; text-decoration: none; }
.sev-high { color: var(--high); background: var(--high-bg); } .sev-med { color: var(--med); background: var(--med-bg); } .sev-low { color: var(--low); background: var(--low-bg); }
.st-open { color: var(--open); background: var(--open-bg); } .st-pr { color: var(--pr); background: var(--pr-bg); } .st-owner { color: var(--owner); background: var(--owner-bg); } .st-fixed { color: var(--fixed); background: var(--fixed-bg); } .st-kept, .st-parked, .st-duplicate { color: var(--kept); background: var(--kept-bg); }
.st-pr a, .st-fixed a { color: inherit; }
.partial { font-size: 12px; font-weight: 600; border-radius: 999px; padding: 1px 7px; color: var(--med); border: 1px solid currentColor; white-space: nowrap; }
.prs { margin: 6px 0 0; font-size: 13px; color: var(--muted); }
.prs a { white-space: nowrap; }
.cmp { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 8px 0 6px; }
.cmp div { background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; }
.cmp dt { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600; }
.cmp dd { margin: 2px 0 0; font-size: 14px; font-variant-numeric: tabular-nums; }
.meta { margin: 0; display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--muted); font-size: 13px; }
.meta code { color: var(--muted); }
.refs { font-size: 12.5px; }
.empty { display: none; text-align: center; color: var(--muted); padding: 32px 0; }
details.rejected { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin: 18px 0; }
details.rejected summary { cursor: pointer; font-weight: 600; }
.rej { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin: 10px 0 0; font-size: 14px; }
.rej dt { font: 600 12.5px/1.6 ui-monospace, "Cascadia Mono", Consolas, monospace; }
.rej dd { margin: 0; color: var(--muted); }
footer { color: var(--muted); font-size: 13px; margin-top: 24px; }
@media (max-width: 640px) {
  h1 { font-size: 24px; margin-top: 20px; }
  .cmp { grid-template-columns: 1fr; }
  .shown { margin-left: 0; width: 100%; }
  .controls { position: static; }
}
`;

const body = `<div class="wrap">
<h1>${esc(data.meta.title)}</h1>
<p class="lede">Every confirmed difference between Zafira v5 and the canonical Bainbridge Legacy app, grouped by page and then by calculations, wiring, routes and bugs. Compared <code>${esc(data.meta.modern)}</code> with <code>${esc(data.meta.legacy)}</code>. Updated ${esc(data.meta.updated)}.</p>
<p class="lede">${esc(data.meta.method)} Entries marked “filed” keep their step-by-step reproductions in the <a href="${FILED_LOG}">original bug log</a>.</p>
${data.meta.merged ? `<p class="prs">Merged on main: ${data.meta.merged.map((p) => `<a href="${REPO}/pull/${p.n}">#${p.n}</a> ${esc(p.label)}`).join(' · ')}</p>` : ''}
${data.meta.prs ? `<p class="prs">Open fix PRs: ${data.meta.prs.map((p) => `<a href="${REPO}/pull/${p.n}">#${p.n}</a> ${esc(p.label)}`).join(' · ')}</p>` : ''}
<div class="stats">
  <div class="stat"><b>${stats.total}</b><span>issues</span></div>
  <div class="stat s-open"><b>${stats.open}</b><span>open</span></div>
  <div class="stat s-pr"><b>${stats.pr}</b><span>fix in an open PR</span></div>
  <div class="stat s-owner"><b>${stats.owner}</b><span>need an owner decision</span></div>
  <div class="stat s-fixed"><b>${stats.fixed}</b><span>fixed on main</span></div>
  <div class="stat s-high"><b>${stats.highOpen}</b><span>high severity, no fix yet</span></div>
</div>
<nav class="toc" aria-label="Pages">${toc}</nav>
<div class="controls">
  <input type="search" id="q" placeholder="Search IDs, titles, files, values" aria-label="Search">
  ${seg('status', [['all', 'All'], ['open', 'Open'], ['pr', 'Fix in PR'], ['owner', 'Owner'], ['fixed', 'Fixed'], ['kept', 'Kept'], ['parked', 'Parked'], ['duplicate', 'Duplicate']])}
  ${seg('kind', [['all', 'All kinds'], ...KINDS.map(([k, l]) => [k, l.split(' ')[0]])])}
  ${seg('sev', [['all', 'Any severity'], ['high', 'High'], ['med', 'Med'], ['low', 'Low']])}
  <span class="shown" id="shown"></span>
</div>
<main>
${data.pages.map(renderPage).join('\n')}
<p class="empty" id="empty">No issues match these filters.</p>
</main>
<details class="rejected">
<summary>Rejected during verification (${data.rejected.length})</summary>
<p class="lede">Auditor findings that Fable checked against both codebases and did not confirm.</p>
<dl class="rej">${data.rejected.map((r) => `<dt>${esc(r.ref)}</dt><dd>${esc(r.why)}</dd>`).join('')}</dl>
</details>
<footer>Owner decision: Legacy and Zafira differ on purpose or Legacy itself is inconsistent, so the owner picks the behaviour before anyone changes code. Fix in PR: a fix is proposed in an open pull request and is not merged.</footer>
</div>`;

const script = `<script>
(function () {
  var state = { status: 'all', kind: 'all', sev: 'all', q: '' };
  var issues = Array.prototype.slice.call(document.querySelectorAll('.issue'));
  var total = issues.length;
  function apply() {
    var shown = 0;
    issues.forEach(function (el) {
      var ok = (state.status === 'all' || el.dataset.status === state.status) &&
        (state.kind === 'all' || el.dataset.kind === state.kind) &&
        (state.sev === 'all' || el.dataset.sev === state.sev) &&
        (!state.q || el.textContent.toLowerCase().indexOf(state.q) !== -1);
      el.hidden = !ok;
      if (ok) shown++;
    });
    document.querySelectorAll('.kind-group').forEach(function (g) { g.hidden = !g.querySelector('.issue:not([hidden])'); });
    document.querySelectorAll('.page').forEach(function (p) {
      var n = p.querySelectorAll('.issue:not([hidden])').length;
      var c = p.querySelector('.count');
      c.textContent = n === +c.dataset.total ? n : n + ' of ' + c.dataset.total;
      p.hidden = n === 0;
      var link = document.querySelector('.toc a[data-page="' + p.id.slice(2) + '"]');
      if (link) { link.hidden = n === 0; link.querySelector('span').textContent = n; }
    });
    document.getElementById('shown').textContent = shown === total ? total + ' issues' : shown + ' of ' + total + ' issues';
    document.getElementById('empty').style.display = shown ? 'none' : 'block';
  }
  document.querySelectorAll('.seg').forEach(function (seg) {
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      seg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      state[seg.dataset.filter] = b.dataset.value;
      apply();
    });
  });
  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value.trim().toLowerCase(); apply(); });
  apply();
})();
</script>`;

const title = `<title>${esc(data.meta.title)}</title>`;
const style = `<style>${css}</style>`;

writeFileSync(
  join(here, 'index.html'),
  `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${title}\n${style}\n</head>\n<body>\n${body}\n${script}\n</body>\n</html>\n`,
);

const fragIdx = process.argv.indexOf('--fragment');
if (fragIdx !== -1 && process.argv[fragIdx + 1]) {
  writeFileSync(process.argv[fragIdx + 1], `${title}\n${style}\n${body}\n${script}\n`);
}
console.log(`tracker: ${stats.total} issues (${stats.open} open, ${stats.pr} in PR, ${stats.owner} owner, ${stats.fixed} fixed, ${stats.kept} kept, ${stats.parked} parked, ${stats.duplicate} duplicate), ${data.rejected.length} rejected`);
