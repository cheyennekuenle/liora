// Where what you write is kept. A page marked by the server is kept in an account; any other lives in this tab.
const root = globalThis.document?.documentElement;
export const inAccount = () => root?.dataset.kept === "account";
let note = "Saved";
export const savingNote = () => note;
/** Says how saving is going, wherever the page shows it. */
export function showSaving(text) { note = text; for (const el of document.querySelectorAll("[data-saving]")) if (el.textContent !== text) el.textContent = text; }
