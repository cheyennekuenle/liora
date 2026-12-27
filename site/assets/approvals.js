import { api, date, element, explainGate } from "./api.js";
import { planName } from "./plans.js";

const $ = id => document.getElementById(id);
const BLOCKED = { refunded: "Fully refunded", disputed: "Payment disputed" };

function describe(p) {
  if (BLOCKED[p.state]) return `${BLOCKED[p.state]}. Access is closed.`;
  if (p.state === "ended") return "Subscription ended.";
  if (!p.authorized) return "Waiting for your approval.";
  return p.claimed ? "Approved and connected to an account." : "Approved. The customer has not activated it yet.";
}

async function decide(button, purchase, decision) {
  const restore = decision === "authorize" && Boolean(BLOCKED[purchase.state]);
  if (restore && !confirm(`${BLOCKED[purchase.state]}. Restore access for ${purchase.email} anyway?`)) return;
  button.disabled = true;
  $("error").textContent = "";
  const { status } = await api("/owner/decisions", { subscriptionId: purchase.subscriptionId, decision, restore });
  if (status === 200) await load();
  else {
    button.disabled = false;
    $("error").textContent = "That decision was not saved. Reload the page and try again.";
  }
}

async function load() {
  const { status, data } = await api("/owner/purchases");
  if (status === 401) return $("gate").replaceChildren(element("p", "Only Liora's owner can approve memberships."), element("a", "Owner sign-in", { href: "/owner/", class: "button" }));
  if (status !== 200) return explainGate($("gate"), status);
  $("gate").hidden = data.purchases.length > 0;
  $("gate").replaceChildren(element("p", "No paid purchases yet."));
  $("purchases").replaceChildren(...data.purchases.map(purchase => {
    const item = element("li", undefined, { class: "sheet" });
    item.append(element("h2", purchase.email ?? "No email on this purchase"),
      element("p", `${planName(purchase.tier, purchase.interval)}. Paid until ${date(purchase.paidThrough)}.`),
      element("p", describe(purchase)));
    const open = purchase.authorized && !BLOCKED[purchase.state];
    if (purchase.state !== "ended") {
      const button = element("button", open ? "Remove approval" : BLOCKED[purchase.state] ? "Restore access" : "Approve membership",
        { type: "button", class: open ? "quiet" : "button" });
      button.addEventListener("click", () => decide(button, purchase, open ? "revoke" : "authorize"));
      item.append(button);
    }
    return item;
  }));
}

await load();
