/**
 * Netlify Database for customer features. Kept apart from the owner's database
 * module, whose single lock would make every saved change wait for every other.
 */
import { toPostgres } from "../owner/database.mjs";

// Postgres sends 64-bit integers as text. Liora's are all safe as numbers.
const number = value => (typeof value === "string" && /^-?\d{1,15}$/u.test(value) ? Number(value) : value);
const BIGINT = 20;

/** Rows with every BIGINT column as a number, whichever driver is in use. */
export function readRows({ rows, fields }) {
  const names = fields.filter(field => field.dataTypeID === BIGINT).map(field => field.name);
  for (const row of rows) for (const name of names) row[name] = number(row[name]);
  return rows;
}

/** `sql("... ?1 ...", value)` returns rows. */
const over = client => async (sql, ...params) => readRows(await client.query(toPostgres(sql, params), params));

export function createMemberDatabase(pool) {
  return {
    sql: over(pool),
    /** Work on the same `subject` waits its turn; other subjects do not. */
    async transaction(subject, work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 7614021))", [subject]);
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
