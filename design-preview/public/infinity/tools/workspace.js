import { dayMonth, monthYear, today } from "../../assets/js/dates.js";
import { field, h } from "../../assets/js/dom.js";
import { duration, plural } from "../../assets/js/model.js";
import { comparison, METRICS, trends, weeklyReview } from "./insights.js";

const periods = [["7", "7 days"], ["14", "14 days"], ["28", "28 days"]];
const intervals = [["week", "Weekly"], ["month", "Monthly"]];
const picker = (label, id, options) => {
  const input = h("select", { id, data: { fk: id } }, options.map(([value, text]) => h("option", { value }, text)));
  return { input, field: field(label, input) };
};

const dateLabel = (date, withYear) => `${dayMonth(date)}${withYear ? ` ${date.slice(0, 4)}` : ""}`;
const range = ({ start, end }) => `${dateLabel(start, start.slice(0, 4) !== end.slice(0, 4))} – ${dateLabel(end, true)}`;
const section = (id, title, ...content) => h("section", { class: "panel infinity-section", "aria-labelledby": id },
  h("h2", { class: "display", id }, title), content);

function compareTable(state, now, days) {
  const { recent, previous } = comparison(state, now, days);
  const makeRow = ({ id, label }) => {
    const delta = recent.totals[id] - previous.totals[id];
    return h("tr", {}, h("th", { scope: "row" }, label), h("td", {}, String(recent.totals[id])),
      h("td", {}, String(previous.totals[id])), h("td", {}, delta > 0 ? `+${delta}` : String(delta)));
  };
  return h("div", {},
    h("p", { class: "quiet small" }, `Recent ${range(recent)} · Previous ${range(previous)}`),
    h("table", { class: "infinity-table" }, h("caption", { class: "sr" }, `Activity from ${range(recent)} compared with ${range(previous)}`),
      h("thead", {}, h("tr", {}, ["Activity", "Recent", "Previous", "Change"].map(label => h("th", { scope: "col" }, label)))),
      h("tbody", {}, METRICS.map(makeRow))));
}

function trendChart(state, now, interval, metric) {
  const periods = trends(state, now, interval);
  const max = Math.max(1, ...periods.map(({ totals }) => totals[metric]));
  if (periods.every(({ totals }) => totals[metric] === 0)) {
    return h("p", { class: "quiet" }, `No activity for this measure in the last six complete ${interval}s.`);
  }
  return h("dl", { class: "infinity-trend" }, periods.map(period => h("div", {},
    h("dt", {}, interval === "month" ? monthYear(period.start) : range(period)),
    h("dd", {}, h("meter", { min: 0, max, value: period.totals[metric], "aria-hidden": "true" }),
      h("span", { class: "num" }, String(period.totals[metric]))))));
}

function review(state, now) {
  const { week, overdue, nextMilestone } = weeklyReview(state, now);
  const { tasks, minutes, rituals, stars, pages } = week.totals;
  const step = (title, summary, label, route) => h("li", {}, h("h3", {}, title), h("p", {}, summary),
    h("a", { class: "more", href: `#/${route}` }, label));
  return section("infinity-review", "Guided weekly review", h("p", { class: "quiet" }, `Last complete week · ${range(week)}`),
    h("ol", { class: "infinity-review" },
      step("Notice what moved forward", `${plural(tasks, "task")} completed, ${plural(stars, "goal milestone")} reached, and ${plural(pages, "journal page")} written. Use a journal entry to capture a win worth remembering.`, "Open Journal", "journal"),
      step("Decide what to carry forward", overdue ? `${plural(overdue, "overdue task")} open today. Pick one to reschedule or clear.` : "You have no overdue tasks today. Pick one priority for this week.", "Open Tasks", "tasks"),
      step("Make room for what matters", `${duration(minutes)} of focus and ${plural(rituals, "habit check-in")} last week. ${nextMilestone ? `Set aside time for your next milestone, “${nextMilestone}”.` : "Set aside time for one focus session or a habit you want to keep."}`, "Open Planner", "planner")));
}

export function mount(slot, state, { allowed }) {
  const now = today();
  const days = picker("Comparison window", "infinity-days", periods);
  const interval = picker("Group trends by", "infinity-interval", intervals);
  const metric = picker("Activity", "infinity-metric", METRICS.map(({ id, label }) => [id, label]));
  const compared = h("div", { "aria-live": "polite" });
  const trended = h("div", { "aria-live": "polite" });
  let closed = false;

  async function verify() {
    if (closed || !slot.isConnected) return false;
    if (await allowed()) return !closed && slot.isConnected;
    closed = true;
    if (slot.isConnected) slot.replaceChildren(h("p", { class: "quiet", role: "status" }, "Infinity tools are unavailable. Reload Analytics to check access again."));
    return false;
  }

  const showComparison = () => compared.replaceChildren(compareTable(state, now, Number(days.input.value)));
  const showTrend = () => trended.replaceChildren(trendChart(state, now, interval.input.value, metric.input.value));
  days.input.addEventListener("change", async () => { if (await verify()) showComparison(); });
  for (const { input } of [interval, metric]) {
    input.addEventListener("change", async () => { if (await verify()) showTrend(); });
  }
  async function recheck() {
    if (await verify()) setTimeout(recheck, 30000);
  }

  slot.replaceChildren(
    section("infinity-comparison", "Period comparison", days.field, compared),
    section("infinity-trends", "Productivity trends", h("div", { class: "infinity-filters" }, interval.field, metric.field), trended),
    review(state, now));
  showComparison();
  showTrend();
  setTimeout(recheck, 30000);
}
