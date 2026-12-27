// Keeps one device and the account in step. Knows nothing about pages or addresses: it is given
// ways to read and change this device, and to reach the server.
import { join, merge, same, split } from "./records.js";

const BATCH = 100, BATCH_CHARS = 1000000, TOO_LONG = 190000, ROUNDS = 8;

/**
 * read() -> { state, prefs }, adopt({ state, prefs }) replaces them.
 * pull(since) and push(changes) -> { ok, status, ... } from the server.
 * busy() is true while someone is typing, when nothing may change under their hands.
 */
export function createSaving({ read, adopt, pull, push, busy = () => false, memory = null }) {
  const shadow = new Map(memory?.records ?? []); let cursor = memory?.cursor ?? 0, running = null, again = false, held = false;
  // Until a new device has heard from the account once, what the account holds is right and defaults are not edits.
  let fresh = memory === null;
  const local = () => { const { state, prefs } = read(); return split(state, prefs, shadow); };

  /** Folds newer records into this device in one step, so an edit cannot slip in between. */
  function absorb(records) {
    const mine = local(); let changed = false;
    for (const { key, version, value } of records) {
      const known = shadow.get(key); if (known && version <= known.version) continue;
      const here = mine.get(key) ?? null, merged = merge(key, known ? known.value : fresh ? here : null, here, value); shadow.set(key, { version, value });
      if (same(merged, here)) continue; changed = true; if (merged === null) mine.delete(key); else mine.set(key, merged);
    }
    // A copy, so later edits here can never alter what is remembered as saved.
    if (changed) adopt(structuredClone(join(mine)));
  }
  function changes() {
    const mine = local(), out = []; let long = 0;
    for (const [key, value] of mine) if (!same(value, shadow.get(key)?.value ?? null)) { if (JSON.stringify(value).length > TOO_LONG) long++; else out.push({ key, base: shadow.get(key)?.version ?? 0, value }); }
    for (const [key, { version, value }] of shadow) if (value !== null && !mine.has(key)) out.push({ key, base: version, value: null });
    return { out, long };
  }
  function* batches(list) {
    let batch = [], size = 0;
    for (const c of list) { const n = JSON.stringify(c).length; if (batch.length && (batch.length === BATCH || size + n > BATCH_CHARS)) { yield batch; batch = []; size = 0; } batch.push(c); size += n; }
    if (batch.length) yield batch;
  }
  /** Returns "saved", "waiting" (someone is typing), "long", or the failed answer's status. */
  async function work(fetchFirst) {
    for (let round = 0; round < ROUNDS; round++) {
      if ((fetchFirst || held) && !busy()) {
        for (let more = true; more;) { const got = await pull(cursor); if (!got.ok) return got.status; absorb(got.records); cursor = got.version; ({ more } = got); }
        held = fresh = false;
      }
      const { out, long } = changes(); if (!out.length) return held ? "waiting" : long ? "long" : "saved";
      for (const batch of batches(out)) {
        const got = await push(batch); if (!got.ok) return got.status;
        for (const { key, version } of got.saved) shadow.set(key, { version, value: batch.find((c) => c.key === key).value });
        if (got.conflicts.length && busy()) held = true; else absorb(got.conflicts);
      }
      if (held && busy()) return "waiting";
    }
    return "waiting";
  }
  return {
    /** One run at a time. A request made meanwhile runs once more afterwards. */
    sync({ fetchFirst = true } = {}) {
      if (running) { again = again || (fetchFirst ? "fetch" : "push"); return running; }
      running = (async () => {
        let result = await work(fetchFirst);
        while (again && (result === "saved" || result === "long")) { const next = again; again = false; result = await work(next === "fetch"); }
        return result;
      })().finally(() => { running = null; again = false; });
      return running;
    },
    absorb: (records, version) => { absorb(records); cursor = version; fresh = false; },
    pending: () => changes().out,
    memory: () => ({ cursor, records: [...shadow] })
  };
}
