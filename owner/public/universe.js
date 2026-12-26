// Added by the server to the owner's My Universe: signing out, and closing when the session ends.
import { $, button, h, notice, openDialog, s } from "/assets/js/dom.js";

const toSignIn = (hash = location.hash) => location.replace(`/owner/${hash}`);
const WARNING_MS = 300000;

/** Null when Liora cannot be reached, so a lost connection never closes the page early. */
async function readStatus() {
  try {
    const response = await fetch("/api/owner/status", { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

let warned = false, endsAt = Infinity;
async function check() {
  const status = await readStatus();
  if (status && status.state !== "open") return toSignIn();
  if (status) endsAt = status.expiresAt;
}
function tick() {
  const left = endsAt - Date.now();
  if (left <= 0) return toSignIn();
  if (left <= WARNING_MS && !warned) {
    warned = true;
    notice("Your session closes in five minutes. Sign in again and this tab will be as you left it.");
  }
}

async function signOut() {
  const response = await fetch("/api/owner/sign-out", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
  }).catch(() => null);
  if (!response?.ok) return notice("You are still signed in, because Liora could not be reached. Try again.", { kind: "trouble" });
  sessionStorage.clear();
  toSignIn("");
}
const askToSignOut = () => openDialog("Sign out?", close => h("div", { class: "stack" },
  h("p", {}, "What you added in this tab is cleared, so nobody can read it after you."),
  h("footer", { class: "row" }, button("Sign out", "gold", event => { event.currentTarget.disabled = true; close(); signOut(); }), button("Stay", "line", close))));

const signOutButton = kind => h("button", { type: "button", class: `btn ${kind} owner-out`, "aria-label": "Sign out", title: "Sign out", on: { click: askToSignOut } },
  s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, s("path", { d: "M13.5 4.5h-8v15h8M10.5 12h9.5M16.5 8.5L20 12l-3.5 3.5" })),
  kind === "plain" && h("span", {}, "Sign out"));
$(".rail-foot").append(signOutButton("plain"));
$(".bar-tools").append(signOutButton("icon"));

// These pages are not open at Liora's own address, so their links lead nowhere here.
for (const link of document.querySelectorAll('#foot a[href="/"], #foot a[href="/system/"]')) link.remove();
document.addEventListener("click", event => {
  if (event.target.closest?.('a[href="/"]')) { event.preventDefault(); location.hash = "#/universe"; }
});

// A page restored by the Back button, or a tab left overnight, is checked again.
addEventListener("pageshow", event => { if (event.persisted) check(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); check(); } });
setInterval(tick, 1000);
await check();
