/** Stripe webhook endpoint: verify, deduplicate, then reconcile with Stripe. */
import { idOf, isStripeId } from "./stripe-client.mjs";
import { verifyStripeSignature } from "./stripe-signature.mjs";
import { reconcileSubscription } from "./reconcile.mjs";
import { readBody, reply } from "./http.mjs";

const MAX_BODY_BYTES = 512 * 1024;

const invoiceSubscription = invoice =>
  idOf(invoice?.parent?.subscription_details?.subscription);

/** Follow a charge to the subscription whose invoice it paid. */
async function chargeSubscription(stripe, charge) {
  const paymentIntent = idOf(charge.payment_intent);
  if (!isStripeId(paymentIntent, "pi")) return null;
  for (const payment of await stripe.invoicePaymentsFor(paymentIntent)) {
    const subscriptionId = invoiceSubscription(await stripe.invoice(idOf(payment.invoice)));
    if (subscriptionId) return subscriptionId;
  }
  return null;
}

const fromCheckout = async (object, stripe) => ({
  subscriptionId: idOf((await stripe.checkoutSession(object.id)).subscription)
});
const fromInvoice = async (object, stripe) => ({
  subscriptionId: invoiceSubscription(await stripe.invoice(object.id))
});
const fromSubscription = async object => ({ subscriptionId: object.id });

/** Each handler names the affected subscription and, if any, a block to record. */
const HANDLERS = {
  "checkout.session.completed": fromCheckout,
  "checkout.session.async_payment_succeeded": fromCheckout,
  "checkout.session.async_payment_failed": fromCheckout,
  "invoice.paid": fromInvoice,
  "invoice.payment_failed": fromInvoice,
  "customer.subscription.created": fromSubscription,
  "customer.subscription.updated": fromSubscription,
  "customer.subscription.deleted": fromSubscription,
  "charge.refunded": async (object, stripe) => {
    const charge = await stripe.charge(object.id);
    // Stripe sets `refunded` only when the whole charge was returned.
    if (charge.refunded !== true) return {};
    return {
      subscriptionId: await chargeSubscription(stripe, charge),
      block: { chargeId: charge.id, reason: "refund" }
    };
  },
  "charge.dispute.created": async (object, stripe) => {
    const charge = await stripe.charge(idOf(object.charge));
    return {
      subscriptionId: await chargeSubscription(stripe, charge),
      block: { chargeId: charge.id, reason: "dispute" }
    };
  }
};

export const HANDLED_EVENTS = Object.freeze(Object.keys(HANDLERS));

async function handle(event, { stripe, store, config, now }) {
  const { subscriptionId, block } = await HANDLERS[event.type](event.data.object, stripe);
  if (!subscriptionId) return "ignored";
  if (!await reconcileSubscription({ stripe, store, config, subscriptionId, now })) return "ignored";
  if (block) await store.addBlock(subscriptionId, block.chargeId, block.reason, now);
  return "processed";
}

export async function handleWebhook(request, context) {
  const { config, store, now, log } = context;
  const body = await readBody(request, MAX_BODY_BYTES);
  if (body === null) return reply(413, { error: "too_large" });

  const verified = await verifyStripeSignature({
    header: request.headers.get("stripe-signature"), body, secret: config.webhookSecret, nowMs: now
  });
  if (!verified) return reply(400, { error: "invalid_signature" });

  let event;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return reply(400, { error: "invalid_event" });
  }
  if (!isStripeId(event?.id, "evt") || typeof event.type !== "string" ||
      typeof event.data?.object !== "object" || event.data.object === null) {
    return reply(400, { error: "invalid_event" });
  }
  // Test events can never affect live memberships, or the reverse.
  if (event.livemode !== config.livemode) return reply(400, { error: "wrong_mode" });
  if (!Object.hasOwn(HANDLERS, event.type)) return reply(200, { received: true });

  const attempt = await store.takeEvent(event.id, event.type, now);
  if (attempt === "done") return reply(200, { received: true });
  // Another worker holds it; a non-2xx answer keeps Stripe retrying.
  if (attempt === "busy") return reply(409, { error: "in_progress" });

  try {
    await store.finishEvent(event.id, attempt, await handle(event, context), Date.now());
    return reply(200, { received: true });
  } catch (error) {
    log("billing_event_failed", { type: event.type, stripeStatus: error?.status ?? null });
    await store.finishEvent(event.id, attempt, "failed", Date.now());
    return reply(500, { error: "retry" });
  }
}
