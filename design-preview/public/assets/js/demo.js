// Fictional demonstration data. Nobody here is real; dates are relative to the day you open it.
import { addDays, today } from "./dates.js"; import { freshWatch } from "./time.js";

export const PERSONA = "Ondine";
const open = { done: false, doneOn: null, note: "", north: false, time: "" };

export function sampleState(now = today()) {
  const d = (n) => addDays(now, n);
  return {
    v: 1, source: "sample", name: "", intention: "",
    tasks: [
      { ...open, id: "t-orchids", title: "Water the orchids", date: now, time: "08:00", area: "Home", done: true, doneOn: now },
      { ...open, id: "t-letter", title: "Finish the letter to Maren", date: now, time: "10:30", area: "People", north: true, note: "Two pages is plenty. Mention the lake house." },
      { ...open, id: "t-proofs", title: "Return the catalogue proofs", date: now, time: "14:00", area: "Work", north: true },
      { ...open, id: "t-walk", title: "Walk to the harbour and back", date: now, time: "17:30", area: "Body" },
      { ...open, id: "t-linen", title: "Fold the good linen", date: now, area: "Home" },
      { ...open, id: "t-frames", title: "Collect the walnut frames", date: d(1), time: "11:00", area: "Craft" },
      { ...open, id: "t-menu", title: "Settle the solstice menu with Ilse", date: d(2), area: "People" },
      { ...open, id: "t-invoice", title: "Send the Tessaly invoice", date: d(3), time: "09:30", area: "Work" },
      { ...open, id: "t-swim", title: "Swim twenty lengths", date: d(4), area: "Body" },
      { ...open, id: "t-piano", title: "Find someone to tune the piano", date: null, area: "Home" },
      { ...open, id: "t-glaze", title: "Try the celadon glaze again", date: null, area: "Craft" },
      { ...open, id: "t-seeds", title: "Order the moonflower seeds", date: d(-1), area: "Home", done: true, doneOn: d(-1) }
    ],
    events: [
      { id: "e-framer", title: "Coffee with the framer", date: now, time: "12:00", end: "12:45", place: "The yard on Tanner Street" },
      { id: "e-supper", title: "Supper with Ilse and Bram", date: now, time: "19:30", end: "22:00", place: "Number 9, Quay Lane" },
      { id: "e-studio", title: "Kiln opening", date: d(1), time: "16:00", end: "17:00", place: "The shared studio" },
      { id: "e-call", title: "Call with the Tessaly gallery", date: d(3), time: "10:00", end: "10:45", place: "" },
      { id: "e-choir", title: "Choir rehearsal", date: d(5), time: "18:00", end: "20:00", place: "St Alder's hall" },
      { id: "e-choir2", title: "Choir rehearsal", date: d(-2), time: "18:00", end: "20:00", place: "St Alder's hall" },
      { id: "e-dentist", title: "Dentist", date: d(9), time: "08:40", end: "09:10", place: "" }
    ],
    countdowns: [
      { id: "c-lake", title: "The lake house", date: d(23), since: d(-38), sky: "elysian", occasion: "holiday", note: "Bring the green blanket and nothing urgent." },
      { id: "c-show", title: "First solo exhibition", date: d(61), time: "18:30", since: d(-70), sky: "midnight", occasion: "milestone", style: "constellation", pinned: true, note: "Fourteen pieces. Eleven are ready." },
      { id: "c-garden", title: "Moonflowers in bloom", date: d(118), since: d(-6), sky: "grove", occasion: "milestone", style: "orbit", note: "" },
      { id: "c-anniv", title: "Nine years with Bram", date: d(12), time: "19:30", since: d(-90), sky: "rosewater", occasion: "appointment", style: "eclipse", tint: "rose", pinned: true, note: "Book the corner table." }
    ],
    goals: [
      { id: "g-show", title: "Hang a solo exhibition", why: "Because the work has been waiting in the dark long enough.", by: d(61),
        steps: [["Choose the fourteen pieces", 1], ["Photograph each one", 1], ["Write the wall text", 1], ["Agree the lighting plan", 1], ["Frame the last three", 0], ["Send the invitations", 0], ["Hang the room", 0]].map(([title, done], i) => ({ id: `s${i}`, title, done: !!done, doneOn: done ? d(-20 + i * 4) : null })) },
      { id: "g-swim", title: "Swim across the bay", why: "To arrive somewhere under my own strength.", by: d(140),
        steps: [["Twenty lengths without stopping", 1], ["Forty lengths", 1], ["First open-water morning", 0], ["Half the bay with Bram in the boat", 0], ["The whole crossing", 0]].map(([title, done], i) => ({ id: `s${i}`, title, done: !!done, doneOn: done ? d(-14 + i * 6) : null })) }
    ],
    journal: [
      { id: "j-1", date: d(-1), time: "21:40", weather: "soft", text: "Rain most of the day, so I stayed with the glaze tests. The third tile came out the colour of the inside of a shell. I wrote the recipe down twice so I can't lose it.\n\nIlse rang about supper. She is bringing the pears." },
      { id: "j-2", date: d(-3), time: "22:05", weather: "clear", text: "Walked home along the quay instead of taking the tram. It added twenty minutes and removed most of the day." },
      { id: "j-3", date: d(-8), time: "07:15", weather: "misty", text: "Slept badly. Made coffee before it was light and watched the lamps go off one street at a time. By the time the last one went I had stopped being cross about it." }
    ],
    focus: { active: null, log: [
      { id: "f1", date: d(-1), minutes: 50, title: "Glaze tests" }, { id: "f2", date: d(-1), minutes: 25, title: "Catalogue proofs" }, { id: "f3", date: d(-3), minutes: 25, title: "Letter to Maren" }, { id: "f4", date: d(-4), minutes: 50, title: "Wall text" }, { id: "f5", date: d(-4), minutes: 15, title: "Studio accounts" },
      { id: "f6", date: d(-6), minutes: 35, title: "Lighting plan" }, { id: "f7", date: d(-8), minutes: 50, title: "Lighting plan" }, { id: "f8", date: d(-9), minutes: 25, title: "Glaze tests" }, { id: "f9", date: d(-11), minutes: 75, title: "Wall text" },
      { id: "f10", date: d(-13), minutes: 25, title: "Catalogue proofs" }, { id: "f11", date: d(-17), minutes: 50, title: "Photographs" }, { id: "f12", date: d(-22), minutes: 40, title: "Photographs" }
    ] },
    rituals: [["r-light", "Open the curtains before the phone", "dawn", [0, 1, 2, 4, 5, 6]], ["r-stretch", "Ten slow stretches", "dawn", [1, 3, 4, 6]], ["r-air", "Walk outside at noon", "day", [1, 2, 3, 5]], ["r-read", "Twelve pages of a real book", "dusk", [1, 2, 3, 4, 5]], ["r-lamp", "Lamps low by ten", "dusk", [2, 3, 5]]]
      .map(([id, title, when, pattern]) => ({ id, title, when, kept: Array.from({ length: 28 }, (_, i) => i).filter((i) => pattern.includes(i % 7)).map((i) => d(-i)) })),
    notes: [
      { id: "n-frame", kind: "note", text: "The framer opens late on Thursdays. Ask for the walnut with the narrow lip, not the one in the window.", date: d(0), pinned: true },
      { id: "n-lamp", kind: "idea", text: "Light the last room with a single lamp and let people find the piece by themselves.", date: d(-1), pinned: false },
      { id: "n-pears", kind: "note", text: "Ilse is bringing pears. We need a sharp cheese and something green.", date: d(-1), pinned: false },
      { id: "n-letters", kind: "idea", text: "A small book of the letters to Maren, one for each year. Grey cloth, no title on the front.", date: d(-5), pinned: false },
      { id: "n-tide", kind: "note", text: "High water at the harbour steps is about forty minutes after the printed time.", date: d(-9), pinned: false }
    ],
    stopwatch: freshWatch()
  };
}
export const openState = () => ({ v: 1, source: "open", name: "", intention: "", tasks: [], events: [], countdowns: [], goals: [], journal: [], focus: { active: null, log: [] }, rituals: [], notes: [], stopwatch: freshWatch() });
