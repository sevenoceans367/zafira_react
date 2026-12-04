import { getPool } from '../db.js';

const ID = 'tc_agency_letter';
const VERSION = 1;
const LOCK_NAME = 'zafira_tc_agency_letter_mig_v1';
const LETTER_TABLE = 'generate_agency_letter_tc';
const BUNKER_TABLE = 'generate_agency_letter_tc_slave2';
const BUNKER_COLLATION = 'utf8mb4_unicode_ci';

/**
 * Columns the Spot letter save (Legacy insertGenerateAgencyLetterDetails, React agencyLetterDb)
 * writes to generate_agency_letter that generate_agency_letter_tc lacks. Types copy
 * generate_agency_letter so TC letters can follow the Spot letter workflow. All are nullable,
 * so the existing TC letter insert (explicit column list) keeps working.
 */
const LETTER_COLUMNS = [
  ['PORT', 'varchar(50)'],
  ['PORTID', 'int'],
  ['KIND_ATTN_TO', 'varchar(500)'],
  ['QTY', 'decimal(16,2)'],
  ['VSL_CONTACT_DETAILS', 'text'],
  ['VSL_ABOUT', 'text'],
  ['BS_SUPPLIER', 'varchar(500)'],
  ['BS_PHYSICAL', 'varchar(500)'],
  ['BS_FUEL_GR_SP', 'varchar(500)'],
  ['BS_QUANTITY', 'varchar(500)'],
  ['BS_DOLOR_APP', 'varchar(500)'],
  ['BA_ABOUT', 'text'],
  ['BA_HSFO_QTY', 'varchar(500)'],
  ['BA_SUPPLIER_T_B_AD', 'varchar(500)'],
  ['BA_NECESSARY_GUID', 'varchar(500)'],
  ['BS_BUNKERING_PORT', 'varchar(500)'],
  ['CARGO_PACKING_DESC', 'varchar(500)'],
  ['TOLERANCE_PERCENT_SUB', 'decimal(16,2)'],
  ['TOLERANCE_PERCENT_ADD', 'decimal(16,2)'],
  ['ETA_DATE', 'datetime'],
  ['BUNKER_SURVEYOR', 'varchar(200)'],
  ['BUNKER_SURVEYORCOM', 'text'],
  ['ETA_DATE1', 'datetime'],
];

/** Spot stores the vessel description as TEXT; the TC table's VARCHAR(150) would reject it. */
const WIDENED_COLUMNS = [['VSL_DETAILS', 'text']];

/** Bunker rows per letter, mirroring generate_agency_letter_slave2. */
const CREATE_BUNKER_TABLE = `CREATE TABLE IF NOT EXISTS ${BUNKER_TABLE} (
  TCSLAVE2ID INT NOT NULL AUTO_INCREMENT,
  GEN_AGENCY_TC_ID INT DEFAULT NULL,
  GRADE VARCHAR(45) DEFAULT NULL,
  SUPPLIER VARCHAR(500) DEFAULT NULL,
  PHYSICAL VARCHAR(100) DEFAULT NULL,
  QUANTITY VARCHAR(100) DEFAULT NULL,
  BUNKERPORT VARCHAR(30) DEFAULT NULL,
  PRIMARY KEY (TCSLAVE2ID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=${BUNKER_COLLATION}`;

const BUNKER_COLUMNS = [
  ['TCSLAVE2ID', 'int', 'NO', 'auto_increment'],
  ['GEN_AGENCY_TC_ID', 'int', 'YES', ''],
  ['GRADE', 'varchar(45)', 'YES', ''],
  ['SUPPLIER', 'varchar(500)', 'YES', ''],
  ['PHYSICAL', 'varchar(100)', 'YES', ''],
  ['QUANTITY', 'varchar(100)', 'YES', ''],
  ['BUNKERPORT', 'varchar(30)', 'YES', ''],
];

let state = 'pending';
export function getTcAgencyLetterMigrationState() {
  return state;
}

function requireSchema(condition, detail) {
  if (!condition) throw new Error(`Incompatible TC agency letter schema: ${detail}`);
}

function normalizeType(type) {
  return String(type).toLowerCase().replace(/^(bigint|int)\(\d+\)/, '$1');
}

function isNullDefault(value) {
  return value == null || value === 'NULL';
}

async function readColumns(conn, table) {
  const [rows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA, COLLATION_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
     ORDER BY ORDINAL_POSITION`,
    [table],
  );
  return rows;
}

async function readLetterColumns(conn) {
  const rows = await readColumns(conn, LETTER_TABLE);
  requireSchema(rows.length > 0, `${LETTER_TABLE} does not exist`);
  const key = rows.find((col) => col.COLUMN_NAME === 'GEN_AGENCY_TC_ID');
  requireSchema(key && key.COLUMN_KEY === 'PRI', `${LETTER_TABLE}.GEN_AGENCY_TC_ID must be the primary key`);
  return new Map(rows.map((col) => [col.COLUMN_NAME, col]));
}

/** Nullable column definition; TEXT takes no DEFAULT clause on MariaDB 10.1. */
function columnDefinition(name, type) {
  return `${name} ${type.toUpperCase()}${type === 'text' ? '' : ' DEFAULT NULL'}`;
}

/** One atomic ALTER that adds only the missing Spot columns and widens VSL_DETAILS. */
function letterAlterStatement(columns) {
  const clauses = [
    ...LETTER_COLUMNS
      .filter(([name]) => !columns.has(name))
      .map(([name, type]) => `ADD COLUMN ${columnDefinition(name, type)}`),
    ...WIDENED_COLUMNS
      .filter(([name, type]) => normalizeType(columns.get(name)?.COLUMN_TYPE || '') !== type)
      .map(([name, type]) => `MODIFY COLUMN ${columnDefinition(name, type)}`),
  ];
  return clauses.length ? `ALTER TABLE ${LETTER_TABLE} ${clauses.join(', ')}` : null;
}

function verifyLetterColumns(columns) {
  for (const [name, type] of [...LETTER_COLUMNS, ...WIDENED_COLUMNS]) {
    const col = columns.get(name);
    requireSchema(col && normalizeType(col.COLUMN_TYPE) === type && col.IS_NULLABLE === 'YES'
      && isNullDefault(col.COLUMN_DEFAULT), `column ${LETTER_TABLE}.${name}`);
  }
}

async function verifyBunkerTable(conn) {
  const [[table]] = await conn.query(
    `SELECT ENGINE, TABLE_COLLATION FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [BUNKER_TABLE],
  );
  requireSchema(table?.ENGINE === 'InnoDB' && table.TABLE_COLLATION === BUNKER_COLLATION,
    `${BUNKER_TABLE} engine or collation`);

  const columns = await readColumns(conn, BUNKER_TABLE);
  requireSchema(columns.length === BUNKER_COLUMNS.length, `${BUNKER_TABLE} column count`);
  for (const [index, [name, type, nullable, extra]] of BUNKER_COLUMNS.entries()) {
    const col = columns[index];
    const collation = type.startsWith('varchar') ? BUNKER_COLLATION : null;
    requireSchema(col.COLUMN_NAME === name && normalizeType(col.COLUMN_TYPE) === type
      && col.IS_NULLABLE === nullable && isNullDefault(col.COLUMN_DEFAULT)
      && String(col.EXTRA).toLowerCase() === extra && col.COLLATION_NAME === collation
      && (name !== 'TCSLAVE2ID' || col.COLUMN_KEY === 'PRI'), `column ${BUNKER_TABLE}.${name}`);
  }
}

export async function runTcAgencyLetterMigration(pool = getPool()) {
  state = 'pending';
  let conn;
  let locked = false;
  let detail;
  try {
    conn = await pool.getConnection();
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 30) AS got', [LOCK_NAME]);
    locked = Number(lock?.got) === 1;
    if (!locked) throw new Error('Could not acquire TC agency letter migration lock');

    // The TC contract-type migration owns creation of the shared ledger.
    const readVersion = async () => {
      const [[row]] = await conn.query('SELECT version FROM zafira_schema_migrations WHERE id = ?', [ID]);
      return row ? Number(row.version) : null;
    };
    const version = await readVersion();
    requireSchema(version == null || version === VERSION, 'unexpected migration version');

    let columns = await readLetterColumns(conn);
    if (version == null) {
      const alter = letterAlterStatement(columns);
      if (alter) await conn.query(alter);
      await conn.query(CREATE_BUNKER_TABLE);
      columns = await readLetterColumns(conn);
    }
    verifyLetterColumns(columns);
    await verifyBunkerTable(conn);

    if (version == null) {
      await conn.query('INSERT INTO zafira_schema_migrations (id, version, notes) VALUES (?, ?, ?)',
        [ID, VERSION, 'TC letters: Spot letter columns + generate_agency_letter_tc_slave2']);
    }
    requireSchema(await readVersion() === VERSION, 'migration ledger version');
  } catch (error) {
    detail = error.message;
  } finally {
    if (locked) {
      try {
        const [[unlock]] = await conn.query('SELECT RELEASE_LOCK(?) AS released', [LOCK_NAME]);
        if (Number(unlock?.released) !== 1) throw new Error('Failed to release TC agency letter migration lock');
      } catch (error) {
        detail ??= error.message;
        conn.destroy();
        conn = null;
      }
    }
    conn?.release();
  }
  state = detail ? 'failed' : 'ready';
  return { ok: state === 'ready', state, detail };
}
