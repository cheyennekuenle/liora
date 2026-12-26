/**
 * Copies one subscription's current state from Stripe into Liora.
 * Webhook contents are never trusted for state, so late, repeated or
 * reordered events all converge on what Stripe says now.
 */
import { idOf, isStripeId } from "./stripe-client.mjs";

const MAX_ATTEMPTS = 3;
const ms = seconds => (Number.isSafeInteger(seconds) ? seconds * 1000 : null);

export const normalizeEmail = value => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 254 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/u.test(email) ? email : null;
};

/** Find the completed checkout behind a subscription, on an approved link only. */
async function findOrigin(stripe, config, subscriptionId) {
  for (const session of await stripe.checkoutSessionsFor(subscriptionId)) {
    if (session.mode === "subscription" && session.status === "complete" &&
        session.livemode === config.livemode && idOf(session.subscription) === subscriptionId &&
        config.paymentLinks.has(idOf(session.payment_link))) {
      return {
        customerId: idOf(session.customer),
        sessionId: session.id,
        paymentLinkId: idOf(session.payment_link),
        email: normalizeEmail(session.customer_details?.email)
      };
    }
  }
  return null;
}

/** The approved plan that has been paid for furthest into the future. */
function latestPaidPlan(invoices, config, subscriptionId) {
  let best = null;
  for (const invoice of invoices) {
    if (invoice.status !== "paid" || invoice.livemode !== config.livemode) continue;
    for (const line of invoice.lines?.data ?? []) {
      const plan = config.prices.get(idOf(line.pricing?.price_details?.price));
      const end = ms(line.period?.end);
      if (!plan || end === null || line.parent?.type !== "subscription_item_details" ||
          line.parent.subscription_item_details?.subscription !== subscriptionId || line.amount < 0) continue;
      const newer = !best || end > best.end || (end === best.end && invoice.created > best.created);
      if (newer) best = { plan, end, created: invoice.created };
    }
  }
  return best;
}

function snapshotOf(subscription, invoices, config) {
  const items = subscription.items?.data ?? [];
  const current = items.length === 1 ? config.prices.get(idOf(items[0].price)) : undefined;
  const paid = current ? latestPaidPlan(invoices, config, subscription.id) : null;
  const plan = paid?.plan ?? current;
  return {
    subscriptionId: subscription.id,
    status: subscription.status,
    // Benefits follow what was paid for, not an unpaid plan change.
    tier: plan?.tier ?? null,
    interval: plan?.interval ?? null,
    paidThrough: paid?.end ?? null,
    cancelAt: ms(subscription.cancel_at) ??
      (subscription.cancel_at_period_end ? ms(items[0]?.current_period_end) : null)
  };
}

/** True when stored; false when the subscription is not a Liora purchase. */
export async function reconcileSubscription({ stripe, store, config, subscriptionId, now }) {
  if (!isStripeId(subscriptionId, "sub")) return false;
  const origin = await store.getOrigin(subscriptionId) ?? await findOrigin(stripe, config, subscriptionId);
  if (!origin) return false;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const generation = await store.beginSync(subscriptionId);
    const subscription = await stripe.subscription(subscriptionId);
    if (subscription.livemode !== config.livemode || idOf(subscription.customer) !== origin.customerId) {
      return false;
    }
    const invoices = await stripe.paidInvoicesFor(subscriptionId);
    if (await store.applySnapshot(generation, origin, snapshotOf(subscription, invoices, config), now)) {
      return true;
    }
  }
  throw new Error("Subscription changed during reconciliation");
}
