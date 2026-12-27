import { api, date, element, explainGate, money } from "./api.js";
import { PLANS } from "./plans.js";

const $ = id => document.getElementById(id);
const field = (name, text) => { document.querySelector(`[data-field="${name}"]`).textContent = text; };

const STATES = {
  active: ["Active"],
  canceling: ["Active, will not renew", "Your membership is cancelled and stays open until the date above."],
  awaiting_approval: ["Paid, waiting for approval", "Your payment is confirmed. Liora is reviewing your membership."],
  awaiting_payment: ["Waiting for payment", "Some payment methods take a few days. Your membership can open once Stripe confirms the payment."],
  renewal_pending: ["Confirming renewal", "Your paid period has ended. Access returns once Stripe confirms the renewal payment."],
  payment_failed: ["Payment failed", "Your renewal payment did not go through. Update your payment method to continue."],
  refunded: ["Refunded", "This membership was refunded in full, so access has ended."],
  disputed: ["Payment disputed", "A payment on this membership was disputed, so access has ended."],
  ended: ["Ended", "This membership has ended."],
  inactive: ["Not active", "Stripe reports that this subscription is not active."],
  unrecognized_plan: ["Not active", "This subscription is on a plan Liora does not recognise."]
};
const INVOICE = { paid: "Paid", open: "Due", void: "Void", uncollectible: "Unpaid" };

function showMembership(m) {
  const [label, explanation] = STATES[m.state] ?? STATES.inactive;
  field("plan", m.tier ? PLANS[m.tier].name : "Not recognised");
  field("status", label);
  field("billing", m.interval === "year" ? "Annual" : m.interval === "month" ? "Monthly" : "Not available");
  const renews = m.state === "active" || (m.state === "awaiting_approval" && m.cancelAt === null);
  field("date-label", renews ? "Next renewal" : "Paid until");
  field("date", m.paidThrough ? date(m.paidThrough) : "No payment yet");
  $("explain").textContent = explanation ?? "";
  $("explain").hidden = !explanation;

  if (m.hasAccess) $("benefit").replaceChildren(element("a", "Open My Universe", { href: "/members/universe/", class: "button" }));

  for (const button of document.querySelectorAll("[data-portal]")) {
    button.disabled = button.dataset.portal === "cancel" && (m.cancelAt !== null || m.state === "ended");
  }
}

function showHistory(history) {
  $("history-empty").hidden = history?.length > 0;
  $("history-table").hidden = !(history?.length > 0);
  if (history === null) $("history-empty").textContent = "Stripe could not be reached. Reload the page to see your payments.";
  $("history-table").querySelector("tbody").replaceChildren(...(history ?? []).map(item => {
    const row = element("tr");
    const link = element("td");
    if (item.url?.startsWith("https://invoice.stripe.com/")) {
      link.append(element("a", "View", { href: item.url, rel: "noopener noreferrer", "aria-label": `View invoice from ${date(item.date)}` }));
    }
    row.append(element("td", date(item.date)), element("td", money(item.total, item.currency)),
      element("td", INVOICE[item.status] ?? item.status), link);
    return row;
  }));
}

for (const button of document.querySelectorAll("[data-portal]")) {
  button.addEventListener("click", async () => {
    $("error").textContent = "";
    button.disabled = true;
    const { status, data } = await api("/portal", { action: button.dataset.portal });
    button.disabled = false;
    if (status === 200 && data.url.startsWith("https://billing.stripe.com/")) location.assign(data.url);
    else $("error").textContent = "Stripe's billing page could not be opened. Nothing has changed. Try again in a moment.";
  });
}

const { status, data } = await api("/membership");
if (status !== 200) {
  explainGate($("gate"), status);
} else if (!data.membership) {
  $("gate").replaceChildren(element("p", "No membership is connected to this account."), element("a", "Activate a purchase", { href: "/activate", class: "button" }));
} else {
  $("gate").hidden = true;
  showMembership(data.membership);
  showHistory(data.history);
}
