import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listCssFiles, processCss } from './theme-colors.mjs';

// Every stylesheet colour needs a dark value. Fix a failure with
// `npm run theme:write -- <file>` or mark a deliberate exception `/* theme: fixed */`.
test('every stylesheet colour has a dark-mode value', () => {
  const missing = [];
  for (const file of listCssFiles()) {
    const { changes } = processCss(fs.readFileSync(file, 'utf8'), file);
    for (const c of changes) missing.push(`${path.relative(process.cwd(), file)}:${c.line} ${c.prop}: ${c.from}`);
  }
  assert.deepEqual(missing, []);
});
