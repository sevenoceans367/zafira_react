import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTcPeriodExtensionsMigration } from './tcPeriodExtensionsMigration.js';

const LONGTEXT = { COLUMN_TYPE: 'longtext', IS_NULLABLE: 'YES', COLUMN_DEFAULT: null };

/** In-memory master table: applies the migration's ALTER and ledger insert. */
function fakePool({ column = null, version = null } = {}) {
  const state = { column, version, queries: [] };
  const pool = {
    state,
    async getConnection() {
      return {
        release() {},
        destroy() {},
        async query(sql) {
          state.queries.push(sql);
          if (sql.includes('GET_LOCK')) return [[{ got: 1 }]];
          if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
          if (sql.startsWith('SELECT version')) return [state.version == null ? [] : [{ version: state.version }]];
          if (sql.includes('information_schema.COLUMNS')) return [state.column ? [state.column] : []];
          if (sql.startsWith('ALTER TABLE chartering_estimate_tc_master ADD COLUMN TC_PERIOD_EXT_JSON LONGTEXT NULL')) {
            state.column = LONGTEXT;
            return [];
          }
          if (sql.startsWith('INSERT INTO zafira_schema_migrations')) { state.version = 1; return []; }
          throw new Error(`unexpected SQL: ${sql}`);
        },
      };
    },
  };
  return pool;
}

test('adds the nullable LONGTEXT column once and records the ledger', async () => {
  const pool = fakePool();
  assert.deepEqual(await runTcPeriodExtensionsMigration(pool), { ok: true, state: 'ready', detail: undefined });
  assert.equal(pool.state.queries.filter((q) => q.startsWith('ALTER')).length, 1);
  assert.equal(pool.state.version, 1);

  const again = await runTcPeriodExtensionsMigration(pool);
  assert.equal(again.ok, true);
  assert.equal(pool.state.queries.filter((q) => q.startsWith('ALTER')).length, 1);
});

test('records an existing matching column without altering the table', async () => {
  const pool = fakePool({ column: LONGTEXT });
  assert.equal((await runTcPeriodExtensionsMigration(pool)).ok, true);
  assert.equal(pool.state.queries.some((q) => q.startsWith('ALTER')), false);
});

test('fails closed on a different column type or ledger version', async () => {
  const wrongType = await runTcPeriodExtensionsMigration(fakePool({ column: { ...LONGTEXT, COLUMN_TYPE: 'text' } }));
  assert.equal(wrongType.ok, false);
  const wrongVersion = await runTcPeriodExtensionsMigration(fakePool({ column: LONGTEXT, version: 2 }));
  assert.equal(wrongVersion.ok, false);
});
