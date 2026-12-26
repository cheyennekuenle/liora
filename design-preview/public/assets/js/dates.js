// Calendar arithmetic on local "YYYY-MM-DD" strings. Pure functions, no DOM.
const LOCALE = "en-GB";
const pad = (n) => String(n).padStart(2, "0");

export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local noon avoids daylight-saving edges when adding days. */
export const fromISO = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const today = () => toISO(new Date());
export const addDays = (iso, n) => { const d = fromISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
export const addMonths = (iso, n) => {
  const d = fromISO(iso), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toISO(d);
};
export const daysBetween = (a, b) => Math.round((fromISO(b) - fromISO(a)) / 864e5);
export const isISO = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && toISO(fromISO(v)) === v;

/** Weeks begin on Monday. */
export const startOfWeek = (iso) => addDays(iso, -((fromISO(iso).getDay() + 6) % 7));
export const weekDays = (iso) => { const s = startOfWeek(iso); return Array.from({ length: 7 }, (_, i) => addDays(s, i)); };
/** Whole weeks covering the month that contains `iso`. */
export function monthGrid(iso) {
  const first = iso.slice(0, 8) + "01";
  const weeks = [];
  for (let w = startOfWeek(first); weeks.length === 0 || w.slice(0, 7) === iso.slice(0, 7); w = addDays(w, 7)) weeks.push(weekDays(w));
  return weeks;
}

const fmt = (options) => { const f = new Intl.DateTimeFormat(LOCALE, options); return (iso) => f.format(fromISO(iso)).replace(",", ""); };
export const longDate = fmt({ weekday: "long", day: "numeric", month: "long" });
export const fullDate = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = fmt({ weekday: "short", day: "numeric", month: "short" });
export const dayMonth = fmt({ day: "numeric", month: "long" });
export const monthYear = fmt({ month: "long", year: "numeric" });
export const weekdayShort = fmt({ weekday: "short" });
export const weekdayLong = fmt({ weekday: "long" });
export const dayNumber = (iso) => Number(iso.slice(8));

export function relativeDay(iso, from = today()) {
  const n = daysBetween(from, iso);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  if (n > 1 && n < 7) return weekdayLong(iso);
  return shortDate(iso);
}
export function partOfDay(hour) {
  if (hour < 5) return "night";
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}
export const greeting = (hour) => ({ night: "Still up", morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" })[partOfDay(hour)];
export const hourOf = (time) => { const [h, m] = time.split(":").map(Number); return h + m / 60; };

const SYNODIC = 29.530588853, NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const NAMES = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
/** Mean lunar phase: 0 new, 0.5 full. Accurate to within about a day. */
export function moon(iso) {
  const age = (((fromISO(iso) - NEW_MOON) / 864e5) % SYNODIC + SYNODIC) % SYNODIC;
  const phase = age / SYNODIC;
  return { phase, lit: (1 - Math.cos(2 * Math.PI * phase)) / 2, name: NAMES[Math.round(phase * 8) % 8] };
}
/** Name of the principal phase if it falls on this day, else null. */
export function principalPhase(iso) {
  const quarters = moon(iso).phase * 4, nearest = Math.round(quarters);
  return Math.abs(quarters - nearest) <= 2 / SYNODIC ? NAMES[(nearest % 4) * 2] : null;
}
