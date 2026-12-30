import { addDays, addMonths, daysBetween, startOfWeek } from "../../assets/js/dates.js";
import { groupTasks, journey } from "../../assets/js/model.js";

export const METRICS = [
  { id: "tasks", label: "Completed tasks" },
  { id: "minutes", label: "Focus minutes" },
  { id: "rituals", label: "Habit check-ins" },
  { id: "stars", label: "Goal milestones" },
  { id: "pages", label: "Journal pages" }
];

const period = (state, start, end) => ({
  start, end, totals: journey(state, end, daysBetween(start, end) + 1)
});

export function comparison(state, now, days) {
  const start = addDays(now, 1 - days);
  return {
    recent: period(state, start, now),
    previous: period(state, addDays(start, -days), addDays(start, -1))
  };
}

/** Six completed calendar periods, newest first. Weeks start on Monday. */
export function trends(state, now, interval) {
  const boundary = interval === "month" ? `${now.slice(0, 7)}-01` : startOfWeek(now);
  const startAt = offset => interval === "month" ? addMonths(boundary, offset) : addDays(boundary, 7 * offset);
  return Array.from({ length: 6 }, (_, i) => period(state, startAt(-i - 1), addDays(startAt(-i), -1)));
}

export function weeklyReview(state, now) {
  const monday = startOfWeek(now);
  const week = period(state, addDays(monday, -7), addDays(monday, -1));
  const overdue = groupTasks(state.tasks, now).overdue.length;
  const nextMilestone = state.goals.flatMap(goal => goal.steps).find(step => !step.done);
  return { week, overdue, nextMilestone: nextMilestone?.title ?? null };
}
