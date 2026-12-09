import { getPool } from '../db.js';

const ID = 'tc_period_extensions';
const VERSION = 1;
const LOCK_NAME = 'zafira_tc_period_extensions_mig_v1';
const TABLE = 'chartering_estimate_tc_master';
export const TC_PERIOD_EXT_COLUMN = 'TC_PERIOD_EXT_JSON';

/**
 * TC Recap "Add Period (Extension)": each extension's TC Terms and which saved Trip Schedule /
 * Off Hire rows belong to it. Legacy has one set of terms per TC, so this has no Legacy column;
 * the rows themselves are saved in the Legacy tables (chartering_estimate_tc_slave8 / slave3).
 * Nullable LONGTEXT, same as TC_IN_RECAP_JSON, so Legacy inserts and updates are unaffected.
 */
let state = 'pending';
export function getTcPeriodExtensionsMigrationState() {
  return state;
}

function requireSchema(condition, detail) {
  if (!condition) throw new Error(`Incompatible TC period extensions schema: ${detail}`);
}

async function readColumn(conn) {
  const [rows] = await conn.query(
    `SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [TABLE, TC_PERIOD_EXT_COLUMN],
  );
  return rows[0] || null;
}

export async function runTcPeriodExtensionsMigration(pool = getPool()) {
  state = 'pending';
  let conn;
  let locked = false;
  let detail;
  try {
    conn = await pool.getConnection();
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 30) AS got', [LOCK_NAME]);
    locked = Number(lock?.got) === 1;
    if (!locked) throw new Error('Could not acquire TC period extensions migration lock');

    // The TC contract-type migration owns creation of the shared ledger.
    const readVersion = async () => {
      const [[row]] = await conn.query('SELECT version FROM zafira_schema_migrations WHERE id = ?', [ID]);
      return row ? Number(row.version) : null;
    };
    const version = await readVersion();
    requireSchema(version == null || version === VERSION, 'unexpected migration version');

    let column = await readColumn(conn);
    if (version == null && !column) {
      await conn.query(`ALTER TABLE ${TABLE} ADD COLUMN ${TC_PERIOD_EXT_COLUMN} LONGTEXT NULL`);
      column = await readColumn(conn);
    }
    requireSchema(column && String(column.COLUMN_TYPE).toLowerCase() === 'longtext'
      && column.IS_NULLABLE === 'YES' && (column.COLUMN_DEFAULT == null || column.COLUMN_DEFAULT === 'NULL'),
    `column ${TABLE}.${TC_PERIOD_EXT_COLUMN}`);

    if (version == null) {
      await conn.query('INSERT INTO zafira_schema_migrations (id, version, notes) VALUES (?, ?, ?)',
        [ID, VERSION, 'TC Recap Add Period (Extension): TC_PERIOD_EXT_JSON']);
    }
    requireSchema(await readVersion() === VERSION, 'migration ledger version');
  } catch (error) {
    detail = error.message;
  } finally {
    if (locked) {
      try {
        const [[unlock]] = await conn.query('SELECT RELEASE_LOCK(?) AS released', [LOCK_NAME]);
        if (Number(unlock?.released) !== 1) throw new Error('Failed to release TC period extensions migration lock');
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
