export function postgresDatabase(client) {
  return {
    prepare(sql) {
      let index = 0;
      const query = sql.replace(/\?/g, () => '$' + ++index);
      return {
        bind(...values) {
          const execute = () => client.query(query, values);
          return {
            first: async () => (await execute()).rows[0],
            all: async () => ({ results: (await execute()).rows }),
            run: async () => ({ meta: { changes: (await execute()).rowCount } }),
          };
        },
      };
    },
  };
}

export async function withPostgres(pool, writes, callback) {
  const client = await pool.connect();
  try {
    await client.query(writes ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if (writes) {
      // Keep overlapping order and payment changes consistent across function instances.
      await client.query('SELECT pg_advisory_xact_lock(45172681)');
    }
    const response = await callback(postgresDatabase(client));
    await client.query(response.ok ? 'COMMIT' : 'ROLLBACK');
    return response;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
