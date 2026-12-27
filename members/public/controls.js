// The customer's controls inside My Universe: membership, signing out, and closing when the session ends.
import { $, button, h, notice, openDialog, s } from "/assets/js/dom.js";
import { api } from "/members/api.js";

const toDoor = (hash = location.hash) => location.replace(`/members/${hash}`);
const WARNING_MS = 300000;
let warned = false, endsAt = Infinity;

async function check() {
  const status = await api("status"); if (!status.ok) return;
  if (status.state !== "open") return toDoor();
  // The server decides where a member without access goes, by the same rule.
  if (status.membership?.hasAccess !== true) return location.reload();
  endsAt = status.expiresAt;
}
function tick() {
  const left = endsAt - Date.now(); if (left <= 0) return toDoor();
  if (left <= WARNING_MS && !warned) { warned = true; notice("Your session closes in five minutes. What you have added is saved."); }
}
async function signOut() {
  const done = await api("sign-out", {});
  if (!done.ok) return notice("You are still signed in, because Liora could not be reached. Try again.", { kind: "trouble" });
  sessionStorage.clear(); toDoor("");
}
const ask = () => openDialog("Sign out?", (close) => h("div", { class: "stack" }, h("p", {}, "What is saved to your account stays there. This tab is cleared, so nobody can read it after you."),
  h("footer", { class: "row" }, button("Sign out", "gold", (event) => { event.currentTarget.disabled = true; close(); signOut(); }), h("a", { class: "btn line", href: "/account" }, "Membership and billing"), button("Stay", "plain", close))));
const control = (kind) => h("button", { type: "button", class: `btn ${kind} owner-out`, "aria-label": "Account and sign out", title: "Account and sign out", on: { click: ask } },
  s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, s("path", { d: "M13.5 4.5h-8v15h8M10.5 12h9.5M16.5 8.5L20 12l-3.5 3.5" })), kind === "plain" && h("span", {}, "Account"));
$(".rail-foot").append(control("plain")); $(".bar-tools").append(control("icon"));

// These pages are not open at Liora's own address, so their links lead nowhere here.
for (const link of document.querySelectorAll('#foot a[href="/"], #foot a[href="/system/"]')) link.remove();
document.addEventListener("click", (event) => { if (event.target.closest?.('a[href="/"]')) { event.preventDefault(); location.hash = "#/universe"; } });
addEventListener("pageshow", (event) => { if (event.persisted) check(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { tick(); check(); } });
setInterval(tick, 1000);
await check();
