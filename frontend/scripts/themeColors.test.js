import test from 'node:test';
import assert from 'node:assert/strict';
import { processCss, processJs } from './theme-colors.mjs';

const run = (css) => processCss(css).css;

test('keeps the light colour and adds a dark token chosen by property', () => {
  assert.equal(run('.a{color:#5b6472}'), '.a{color:light-dark(#5b6472, var(--dk-text-2))}');
  assert.equal(run('.a{background:#fff}'), '.a{background:light-dark(#fff, var(--dk-surface))}');
  assert.equal(run('.a{border:1px solid #dfe2e7}'), '.a{border:1px solid light-dark(#dfe2e7, var(--dk-border))}');
});

test('pale tints get a dark tint of the same hue; solid fills stay', () => {
  assert.equal(run('.a{background:#fdece4}'), '.a{background:light-dark(#fdece4, var(--dk-orange-bg))}');
  assert.equal(run('.a{background:#f8d7da}'), '.a{background:light-dark(#f8d7da, var(--dk-red-bg))}');
  assert.equal(run('.a{background:#f4652c;color:#fff}'), '.a{background:#f4652c;color:#fff}');
});

test('running twice changes nothing more', () => {
  const once = run('.a{color:#1b2430;background:linear-gradient(#fff,#f8fafc)}');
  assert.equal(run(once), once);
});

test('leaves url(), var() fallbacks and transparent alone', () => {
  const css = ".a{background:url('x.svg#fff') var(--x, #fff);border-color:transparent}";
  assert.equal(run(css), css);
});

test('shadows: a soft shadow stays, a hairline ring follows the border ramp', () => {
  assert.equal(run('.a{box-shadow:0 4px 12px rgba(0,0,0,0.1)}'), '.a{box-shadow:0 4px 12px rgba(0,0,0,0.1)}');
  assert.equal(run('.a{box-shadow:0 0 0 1px #dfe2e7}'), '.a{box-shadow:0 0 0 1px light-dark(#dfe2e7, var(--dk-border))}');
});

test('black overlays become white overlays', () => {
  assert.equal(
    run('.a{background:rgba(0, 0, 0, 0.04)}'),
    '.a{background:light-dark(rgba(0, 0, 0, 0.04), rgba(255, 255, 255, 0.06))}',
  );
});

test('brand primary is lightened as text and kept as a fill', () => {
  assert.equal(
    run('.a{color:var(--color-primary);background:var(--color-primary)}'),
    '.a{color:light-dark(var(--color-primary), var(--dk-blue-fg));background:var(--color-primary)}',
  );
});

test('theme: fixed opts out a declaration, a rule or a file', () => {
  assert.equal(run('.a{color:#333; /* theme: fixed */}'), '.a{color:#333; /* theme: fixed */}');
  assert.equal(run('.a{/* theme: fixed */color:#333}'), '.a{/* theme: fixed */color:#333}');
  assert.equal(run('/* theme: fixed */\n.a{color:#333}'), '/* theme: fixed */\n.a{color:#333}');
});

test('rules that set their own color-scheme are left alone', () => {
  const css = '.a{color-scheme:dark;color:#333}';
  assert.equal(run(css), css);
});

test('inline style objects in checked JS files get the same treatment', () => {
  const src = "const s = { color: '#376eb8', backgroundColor: '#fff', fontWeight: '600' };";
  assert.equal(
    processJs(src).source,
    "const s = { color: 'light-dark(#376eb8, var(--dk-blue-fg))', backgroundColor: 'light-dark(#fff, var(--dk-surface))', fontWeight: '600' };",
  );
});

test('a module colour variable used as text gets a dark value; as a fill it keeps its colour', () => {
  assert.equal(
    run('.a{--navy:#274670}.b{color:var(--navy);background:var(--navy)}'),
    '.a{--navy:#274670}.b{color:light-dark(var(--navy), var(--dk-blue-fg));background:var(--navy)}',
  );
});

test('a custom property holding a soft shadow keeps its colour', () => {
  const css = ':root{--shadow-sm:0 1px 2px 0 rgba(0, 0, 0, 0.05);--lift:0 4px 12px rgba(0, 0, 0, 0.1)}';
  assert.equal(run(css), css);
});
