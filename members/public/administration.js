// The owner's list of customers and purchases. It shows who someone is and what they paid for,
// never what they have written: Liora has no way to open a customer's saved data from here.
import { $, announce, button, empty, h, icon, mark, notice, openDialog } from "/assets/js/dom.js";
import { scene } from "/assets/js/art.js";
import { api } from "/members/api.js";

const ADMIN = "/api/administration/", BILLING = "/api/billing/owner/";
const day = (ms) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(new Date(ms));
const TIERS = { celestial: "Celestial", infinity: "Infinity" };
const STANDING = {
  active: "Open", canceling: "Open, will not renew", awaiting_approval: "Paid, waiting for your approval", awaiting_payment: "Waiting for payment", renewal_pending: "Waiting for renewal",
  payment_failed: "Renewal payment failed", refunded: "Refunded, closed", disputed: "Payment disputed, closed", ended: "Ended", inactive: "Not active", unrecognized_plan: "Unrecognised plan"
};
const standing = (m) => (m === "unavailable" ? "Membership cannot be checked" : !m ? "No membership" : `${TIERS[m.tier] ?? "Membership"}: ${STANDING[m.state] ?? "Not active"}${m.hasAccess && m.paidThrough ? ` until ${day(m.paidThrough)}` : ""}`);

let members = [], purchases = [], sample = false, search = "";
const settled = (text) => { notice(text); return load(); };
async function send(path, body, base, done) {
  if (sample) return notice("This is a preview, so nothing was changed.");
  const result = await api(path, body, base);
  if (result.status === 401) return location.replace("/owner/");
  return result.ok ? settled(done) : notice("That was not saved. Reload the page and try again.", { kind: "trouble" });
}
const confirmFirst = (title, text, label, run) => openDialog(title, (close) => h("div", { class: "stack" }, h("p", {}, text), h("footer", { class: "row" }, button(label, "gold", () => { close(); run(); }), button("Cancel", "line", close))));

function memberRow(m) {
  const decide = (action, done) => send("decisions", { id: m.id, action }, ADMIN, done), away = m.status === "suspended";
  const seen = [`Joined ${day(m.joinedAt)}`, m.signedInAt && `signed in ${day(m.signedInAt)}`, m.savedAt && `last saved ${day(m.savedAt)}`].filter(Boolean).join(", ");
  return h("li", {}, h("div", {}, h("h3", {}, m.email), h("p", { class: "standing" }, away ? "Suspended. " : "", standing(m.membership)), h("p", {}, `${seen}.`), m.newKeysUntil && h("p", {}, "May set up a new passkey and authenticator within a day of your permission.")),
    h("div", { class: "row" }, away ? button("Restore", "line", () => decide("restore", "The account is open again."), { "aria-label": `Restore ${m.email}` }) : [
      !m.newKeysUntil && button("Allow new keys", "plain", () => confirmFirst("Allow new keys?", `For the next 24 hours, whoever can read email sent to ${m.email} can create a new passkey and authenticator for this account by joining again with that address. The old ones then stop working. Do this only when you are sure who is asking.`, "Allow new keys", () => decide("allow_new_keys", "They can now join again with the same email address.")), { "aria-label": `Allow new keys for ${m.email}` }),
      button("Sign out", "plain", () => decide("sign_out", "Signed out on every device."), { "aria-label": `Sign ${m.email} out everywhere` }),
      button("Suspend", "plain danger", () => confirmFirst("Suspend this account?", `${m.email} is signed out everywhere and cannot return until you restore the account. Nothing they saved is removed, and Stripe keeps billing until the subscription is cancelled there.`, "Suspend", () => decide("suspend", "The account is suspended.")), { "aria-label": `Suspend ${m.email}` })]));
}
function purchaseRow(p) {
  const blocked = p.state === "refunded" || p.state === "disputed", open = p.authorized && !blocked, name = p.email ?? "No email on this purchase";
  const decide = (decision, done) => send("decisions", { subscriptionId: p.subscriptionId, decision, restore: decision === "authorize" && blocked }, BILLING, done);
  return h("li", {}, h("div", {}, h("h3", {}, name), h("p", { class: "standing" }, `${TIERS[p.tier] ?? "Unrecognised plan"}, billed ${p.interval === "year" ? "annually" : "monthly"}: ${STANDING[p.state] ?? "Not active"}`), h("p", {}, `Paid until ${day(p.paidThrough)}. ${p.claimed ? "Connected to an account." : "Not connected to an account yet."}`)),
    h("div", { class: "row" }, p.state !== "ended" && (open ? button("Remove approval", "plain danger", () => confirmFirst("Remove approval?", `My Universe closes for ${name} straight away. Stripe is not changed, so cancel or refund there if you need to.`, "Remove approval", () => decide("revoke", "Approval removed.")), { "aria-label": `Remove approval for ${name}` })
      : button(blocked ? "Restore access" : "Approve", "line", () => (blocked ? confirmFirst("Restore access?", `This purchase was ${p.state}. Open the membership again anyway?`, "Restore access", () => decide("authorize", "Access restored.")) : decide("authorize", "Membership approved.")), { "aria-label": `${blocked ? "Restore access for" : "Approve"} ${name}` }))));
}
function draw() {
  const found = members.filter((m) => m.email.includes(search.trim().toLowerCase()));
  $("#members").replaceChildren(found.length ? h("ul", { class: "people" }, found.map(memberRow)) : members.length ? h("p", { class: "quiet" }, `Nobody matches “${search.trim()}”.`) : empty({ scene: scene("page"), title: "Nobody has joined yet", text: "New accounts appear here as soon as they are created.", level: "h3", compact: true }));
  $("#purchases").replaceChildren(purchases === null ? h("p", { class: "quiet" }, "Purchases appear once Stripe is connected.") : purchases.length ? h("ul", { class: "people" }, purchases.map(purchaseRow)) : h("p", { class: "quiet" }, "No paid purchases yet."));
}
const say = (text) => h("p", {}, icon("alert"), h("span", {}, text));

async function load() {
  const list = await api("members", null, ADMIN);
  if (list.status === 401) return location.replace("/owner/");
  if (list.error === "elsewhere") {
    sample = true; ({ members, purchases } = (await import("/members/samples.js")));
    $("#connected").replaceChildren(say("This is a preview. Everyone here is invented, and your real list opens only at Liora's own address."));
    return draw();
  }
  if (!list.ok) { $("#members").replaceChildren(h("p", {}, list.error === "closed" ? "Customer accounts are not switched on yet." : "The list could not be reached. Reload the page to try again.")); return announce("The list is not available."); }
  members = list.members;
  const paid = list.connected.stripe ? await api("purchases", null, BILLING) : null; purchases = paid?.ok ? paid.purchases : null;
  $("#connected").replaceChildren(...[!list.connected.email && say("Email is not connected, so nobody new can join yet."), !list.connected.stripe && say("Stripe is not connected, so no membership can open yet.")].filter(Boolean));
  draw();
}

$("#mark").prepend(mark());
$("#ad-search").append(icon("search"), h("input", { class: "input", type: "search", "aria-label": "Search accounts by email", placeholder: "Search by email", on: { input: (event) => { search = event.target.value; draw(); } } }));
await load();
