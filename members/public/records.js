// How a day becomes separate saved records, and how two versions of one become a single version
// without losing words. Pure, no DOM and no network.
const LISTS = ["tasks", "events", "countdowns", "goals", "journal", "rituals", "notes"];
const plain = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

/** The same text for the same value, whatever order its fields arrived in. */
const canon = (x) => JSON.stringify(x, (_, v) => (plain(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
export const same = (a, b) => canon(a) === canon(b);

/** Gives each item a place between its neighbours, moving as few as possible. */
function placed(items, placeOf) {
  const known = items.map((x) => placeOf(x.id)); let last = null;
  return items.map((item, i) => {
    const keep = known[i] !== undefined && (last === null || known[i] > last), next = keep ? null : known.slice(i + 1).find((p) => p !== undefined && (last === null || p > last));
    last = keep ? known[i] : last === null ? (next === undefined ? 0 : next - 1) : next === undefined ? last + 1 : (last + next) / 2;
    return { at: last, item };
  });
}

/** Everything in Liora as key and value. `known` maps keys to what was last saved. */
export function split(state, prefs, known = new Map()) {
  const out = new Map(), put = (key, value) => out.set(key, JSON.parse(JSON.stringify(value)));
  put("about", { source: state.source, name: state.name, intention: state.intention });
  for (const [name, items] of [...LISTS.map((k) => [k, state[k]]), ["log", state.focus.log]]) {
    for (const row of placed(items, (id) => known.get(`${name}:${id}`)?.value?.at)) put(`${name}:${row.item.id}`, row);
  }
  put("focus", { active: state.focus.active }); put("stopwatch", state.stopwatch); put("look", prefs);
  return out;
}

/** The way back. `prefs` is null when none were ever saved. */
export function join(records) {
  const list = (name) => [...records].filter(([key, v]) => v && key.startsWith(`${name}:`)).map(([key, v]) => ({ ...v, key }))
    .sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1)).map((v) => v.item);
  const about = records.get("about") ?? {};
  return {
    state: { v: 1, source: about.source ?? "open", name: about.name ?? "", intention: about.intention ?? "", ...Object.fromEntries(LISTS.map((k) => [k, list(k)])),
      focus: { active: records.get("focus")?.active ?? null, log: list("log") }, ...(records.get("stopwatch") && { stopwatch: records.get("stopwatch") }) },
    prefs: records.get("look") ?? null
  };
}

const byId = (list) => list.every((x) => plain(x) && typeof x.id === "string");
const words = (list) => list.every((x) => typeof x === "string");
function combineLists(base, mine, theirs) {
  if (words(mine) && words(theirs)) {
    const old = new Set(base), dropped = new Set([...old].filter((x) => !mine.includes(x) || !theirs.includes(x)));
    return [...new Set([...theirs, ...mine])].filter((x) => !dropped.has(x));
  }
  if (!byId(mine) || !byId(theirs)) return mine;
  const find = (list, id) => list.find((x) => x.id === id) ?? null;
  return [...new Set([...theirs, ...mine].map((x) => x.id))].map((id) => combine(find(base, id), find(mine, id), find(theirs, id))).filter((x) => x !== null);
}
/** Three-way: a field changed on one device wins; when both changed it, this device's later save wins. */
function combine(base, mine, theirs, field = "") {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (mine === null || theirs === null) return mine ?? theirs; // an edit outlives a removal
  if (plain(mine) && plain(theirs)) {
    const from = plain(base) ? base : {}, keys = new Set([...Object.keys(theirs), ...Object.keys(mine)]);
    return Object.fromEntries([...keys].map((k) => [k, combine(from[k] ?? null, mine[k] ?? null, theirs[k] ?? null, k)]));
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) return combineLists(Array.isArray(base) ? base : [], mine, theirs);
  // Pages and notes: nobody's words are dropped.
  if (field === "text" && typeof mine === "string" && typeof theirs === "string") return theirs.includes(mine) ? theirs : mine.includes(theirs) ? mine : `${theirs.trimEnd()}\n\n${mine.trimStart()}`;
  return mine;
}
/** A running clock is one thing: the device that saved it first was awake, so its version stands. */
const CLOCKS = ["focus", "stopwatch"];
export function merge(key, base, mine, theirs) {
  if (CLOCKS.includes(key) && theirs !== null) return same(base, theirs) ? mine : theirs;
  return combine(base, mine, theirs);
}
