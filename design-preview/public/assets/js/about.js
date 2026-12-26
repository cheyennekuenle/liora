// The honest account of what this preview is. Shown in Settings and from the preview label in the navigation.
import { button, h, openDialog } from "./dom.js"; import { state } from "./store.js";
export const REAL = ["Tasks, events, goals, rituals, notes and journal pages", "Countdowns, the focus timer, Pomodoro cycles and the stopwatch, which keep time through a refresh", "Quick Capture, search and undo", "Your Journey and Analytics, counted from what is in this tab", "Skies, text size, motion and layout choices"];
export const SAMPLE = ["Ondine, Bram, Ilse and every task, event, note and page you first see", "Past focus sessions, kept rituals and finished milestones", "Dates, which are set relative to the day you open the preview"];
export const NOT_YET = ["Customer accounts, and saved data between visits", "Encrypted storage, so please keep private thoughts elsewhere for now", "Reminders, notifications and calendar connections", "Memberships and payments"];
export const aboutPreview = (level = "h3") => h("div", { class: "about-preview" }, [["Works here, in this tab only", REAL], ["Demonstration data", SAMPLE], ["Not built yet", NOT_YET]].map(([title, list]) => h("section", {}, h(level, {}, title), h("ul", {}, list.map((x) => h("li", {}, x))))));
export function openAbout() { openDialog("About this preview", (close) => h("div", { class: "stack", style: { "--space": "1.5rem" } }, h("p", { class: "quiet" }, "This is a design preview. Nothing is sent anywhere, and what you add is gone when you close the tab."), aboutPreview(), h("footer", { class: "row" }, button("Done", "gold", close), h("a", { class: "btn line", href: "#/settings", on: { click: close } }, "Preview data settings"))), { wide: true }); }
export const isSample = () => state.source === "sample";
/** Marks a section that is showing invented data. Disappears once the preview is cleared. */
export const sampleTag = (text = "Sample data") => isSample() && h("span", { class: "sample" }, text);
