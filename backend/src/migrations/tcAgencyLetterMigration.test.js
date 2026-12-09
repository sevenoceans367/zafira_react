import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTcAgencyLetterMigration } from './tcAgencyLetterMigration.js';

const col = (name, type, { nullable = true, key = '', extra = '', collation = null } = {}) => ({
  COLUMN_NAME: name, COLUMN_TYPE: type, IS_NULLABLE: nullable ? 'YES' : 'NO', COLUMN_DEFAULT: null,
  COLUMN_KEY: key, EXTRA: extra, COLLATION_NAME: collation,
});

/** generate_agency_letter_tc as it stands on prod (zafira_db, 2026-12-03). */
function prodLetterTable() {
  return [
    col('GEN_AGENCY_TC_ID', 'int', { nullable: false, key: 'PRI', extra: 'auto_increment' }),
    col('COMID', 'int'), col('MODULEID', 'int'), col('MCOMPANYID', 'int'), col('DATE', 'date'),
    col('VSL_DETAILS', 'varchar(150)'), col('VENDORID', 'varchar(50)'), col('PORT_OF_CALL', 'varchar(150)'),
    col('PURPOSE_OF_CALL', 'varchar(150)'), col('TERMO_OF_TOLERANCE', 'varchar(500)'), col('CARGO_DETAILS', 'varchar(500)'),
    col('USERNAMEID', 'varchar(500)'), col('USERNAME', 'varchar(500)'), col('PASSWORD', 'varchar(500)'),
    col('SHIP_OWNER', 'varchar(150)'), col('STATUS', 'int'), col('COUNTRY_ID', 'int'), col('RANDOMID', 'int'),
    col('LOGINID', 'int'), col('MAIN_DESCRIPTION', 'text'),
  ];
}

function bunkerTable() {
  const utf = 'utf8mb4_unicode_ci';
  return [
    col('TCSLAVE2ID', 'int(11)', { nullable: false, key: 'PRI', extra: 'auto_increment' }),
    col('GEN_AGENCY_TC_ID', 'int(11)'), col('GRADE', 'varchar(45)', { collation: utf }),
    col('SUPPLIER', 'varchar(500)', { collation: utf }), col('PHYSICAL', 'varchar(100)', { collation: utf }),
    col('QUANTITY', 'varchar(100)', { collation: utf }), col('BUNKERPORT', 'varchar(30)', { collation: utf }),
  ];
}

/** In-memory schema that applies the migration's ALTER and CREATE statements. */
function fakePool({ letter = prodLetterTable(), bunker = null, version = null, got = 1 } = {}) {
  const schema = { letter: new Map(letter.map((c) => [c.COLUMN_NAME, c])), bunker };
  const sessions = [];
  const pool = { schema, sessions, async getConnection() {
    const session = { queries: [], closed: false, destroyed: false,
      release() { this.closed = true; }, destroy() { this.destroyed = true; },
      async query(sql, params = []) {
        this.queries.push(sql);
        if (sql.includes('GET_LOCK')) return [[{ got }]];
        if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
        if (sql.startsWith('SELECT version')) return [version == null ? [] : [{ version }]];
        if (sql.startsWith('INSERT INTO zafira_schema_migrations')) { version = 1; return []; }
        if (sql.startsWith('ALTER TABLE generate_agency_letter_tc ')) {
          for (const [, verb, name, type] of sql.matchAll(/(ADD|MODIFY) COLUMN (\w+) ([A-Z]+(?:\(\d+(?:,\d+)?\))?)/g)) {
            assert.equal(verb === 'ADD', !schema.letter.has(name), `${verb} ${name}`);
            schema.letter.set(name, col(name, type.toLowerCase()));
          }
          return [];
        }
        if (sql.startsWith('CREATE TABLE IF NOT EXISTS generate_agency_letter_tc_slave2')) {
          schema.bunker ??= bunkerTable();
          return [];
        }
        if (sql.includes('information_schema.TABLES')) {
          return [schema.bunker ? [{ ENGINE: 'InnoDB', TABLE_COLLATION: 'utf8mb4_unicode_ci' }] : []];
        }
        if (sql.includes('information_schema.COLUMNS')) {
          if (params[0] === 'generate_agency_letter_tc') return [[...schema.letter.values()]];
          if (params[0] === 'generate_agency_letter_tc_slave2') return [schema.bunker || []];
        }
        throw new Error(`Unexpected query ${sql}`);
      },
    };
    sessions.push(session);
    return session;
  } };
  return pool;
}

test('adds the Spot letter columns in one ALTER, creates the bunker table and stamps the ledger once', async () => {
  const pool = fakePool();
  assert.deepEqual(await runTcAgencyLetterMigration(pool), { ok: true, state: 'ready', detail: undefined });
  assert.equal((await runTcAgencyLetterMigration(pool)).ok, true);

  const [first, repeated] = pool.sessions;
  const alters = first.queries.filter((sql) => sql.startsWith('ALTER TABLE'));
  assert.equal(alters.length, 1);
  assert.equal(alters[0].match(/ADD COLUMN/g).length, 23);
  assert.match(alters[0], /MODIFY COLUMN VSL_DETAILS TEXT(,|$)/);
  assert.doesNotMatch(alters[0], /TEXT DEFAULT/);
  assert.equal(first.queries.filter((sql) => sql.startsWith('CREATE TABLE')).length, 1);
  assert.equal(first.queries.filter((sql) => sql.startsWith('INSERT INTO')).length, 1);
  assert.equal(repeated.queries.every((sql) => sql.startsWith('SELECT')), true);
  for (const session of pool.sessions) {
    assert.match(session.queries[0], /GET_LOCK/);
    assert.match(session.queries.at(-1), /RELEASE_LOCK/);
    assert.equal(session.closed, true);
  }
  assert.equal(pool.schema.letter.get('PORT').COLUMN_TYPE, 'varchar(50)');
  assert.equal(pool.schema.letter.get('MAIN_DESCRIPTION').COLUMN_TYPE, 'text');
});

test('adds only the columns a partially altered table is still missing', async () => {
  const letter = [...prodLetterTable(), col('PORT', 'varchar(50)'), col('ETA_DATE', 'datetime')];
  const pool = fakePool({ letter });
  assert.equal((await runTcAgencyLetterMigration(pool)).ok, true);
  const [alter] = pool.sessions[0].queries.filter((sql) => sql.startsWith('ALTER TABLE'));
  assert.equal(alter.match(/ADD COLUMN/g).length, 21);
  assert.doesNotMatch(alter, /ADD COLUMN (PORT|ETA_DATE) /);
});

test('fails closed without stamping the ledger when existing columns are incompatible', async () => {
  for (const [letter, error] of [
    [[...prodLetterTable(), col('PORT', 'int')], /column generate_agency_letter_tc\.PORT/],
    [[...prodLetterTable(), col('QTY', 'decimal(16,2)', { nullable: false })], /column generate_agency_letter_tc\.QTY/],
    [[], /generate_agency_letter_tc does not exist/],
  ]) {
    const pool = fakePool({ letter });
    const result = await runTcAgencyLetterMigration(pool);
    assert.equal(result.ok, false);
    assert.match(result.detail, error);
    assert.equal(pool.sessions[0].queries.some((sql) => sql.startsWith('INSERT INTO')), false);
    assert.match(pool.sessions[0].queries.at(-1), /RELEASE_LOCK/);
  }
});

test('fails closed when a pre-existing bunker table does not match', async () => {
  const bunker = bunkerTable();
  bunker[2] = col('GRADE', 'varchar(20)', { collation: 'utf8mb4_unicode_ci' });
  const result = await runTcAgencyLetterMigration(fakePool({ bunker }));
  assert.equal(result.ok, false);
  assert.match(result.detail, /generate_agency_letter_tc_slave2\.GRADE/);
});

test('does nothing when the migration lock is held elsewhere', async () => {
  const pool = fakePool({ got: 0 });
  const result = await runTcAgencyLetterMigration(pool);
  assert.equal(result.ok, false);
  assert.match(result.detail, /lock/);
  assert.equal(pool.sessions[0].queries.length, 1);
});
