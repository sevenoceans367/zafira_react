export async function runLaytimeOwnAllowanceMigration(pool) {
  const connection = await pool.getConnection();
  const lock = 'zafira_laytime_own_allowance_v1';
  let locked = false;
  try {
    const [[result]] = await connection.query('SELECT GET_LOCK(?, 30) AS acquired', [lock]);
    locked = Number(result?.acquired) === 1;
    if (!locked) throw new Error('Could not lock the Laytime allowance migration.');
    const findColumn = async () => {
      const [[column]] = await connection.query(`SELECT COLUMN_NAME AS Field, COLUMN_TYPE AS Type, IS_NULLABLE AS Nullable
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'laytime_master' AND COLUMN_NAME = 'LAYTIME_ALLOWED_OWN'`);
      return column;
    };
    if (!await findColumn()) {
      await connection.query('ALTER TABLE laytime_master ADD COLUMN LAYTIME_ALLOWED_OWN DECIMAL(18,4) NULL DEFAULT NULL');
    }
    const column = await findColumn();
    if (column?.Field !== 'LAYTIME_ALLOWED_OWN' || column.Type.toLowerCase() !== 'decimal(18,4)' || column.Nullable !== 'YES') {
      throw new Error('Incompatible Laytime own-allowance column.');
    }
  } finally {
    try {
      if (locked) await connection.query('SELECT RELEASE_LOCK(?)', [lock]);
    } finally {
      connection.release();
    }
  }
}
