/**
 * Netlify Database (Postgres) behind the small prepare/bind interface that
 * Liora's existing SQL was written for, so those statements run unchanged.
 */

// SQLite ran one write at a time, and the attempt limit and one-time rules rely
// on that. Postgres does not, so every transaction here takes this lock first.
const OWNER_LOCK = "SELECT pg_advisory_xact_lock(7614021)";

function typeOf(value) {
  if (typeof value === "string") return "text";
  if (Number.isSafeInteger(value)) return "bigint";
  if (value instanceof Uint8Array) return "bytea";
  throw new TypeError("Unsupported database value");
}

/** ?1 becomes $1 with an explicit type, because Postgres cannot always infer one. */
export function toPostgres(sql, params) {
  return sql.replace(/\?(\d+)/gu, (_, n) => `$${n}::${typeOf(params[n - 1])}`);
}

const over = client => ({
  prepare: sql => ({
    bind: (...params) => {
      const all = async () => (await client.query(toPostgres(sql, params), params)).rows;
      return { all, first: async () => (await all())[0] ?? null };
    }
  })
});

export function createOwnerDatabase(pool) {
  return {
    ...over(pool),
    /** Commits when `work` returns, and undoes everything when it throws. */
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(OWNER_LOCK);
        const result = await work(over(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
