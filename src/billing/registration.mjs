/**
 * Which purchases let someone new open a Liora account.
 *
 * A purchase counts when it would open My Universe but for the owner's approval:
 * paid, current, not refunded or disputed, on an approved plan and link, and not
 * yet connected to any account. Nothing the visitor sends is taken as proof.
 */
import { evaluateMembership } from "./membership.mjs";
import { reconcileSubscription } from "./reconcile.mjs";
import { idOf } from "./stripe-client.mjs";

/** `email` must be normalized. Callers must also have proof that the visitor reads it. */
export function createRegistrationGate({ config, store, stripe }) {
  /** The same blocks the webhook records. One the owner has cleared stays cleared. */
  async function recordReturns(subscriptionId, now) {
    for (const invoice of await stripe.paidInvoicesFor(subscriptionId)) {
      for (const { payment } of await stripe.paymentsOf(invoice.id)) {
        const paymentIntent = idOf(payment?.payment_intent);
        if (!paymentIntent) continue;
        for (const charge of await stripe.chargesOf(paymentIntent)) {
          if (charge.refunded === true) await store.addBlock(subscriptionId, charge.id, "refund", now);
          if (charge.disputed === true) await store.addBlock(subscriptionId, charge.id, "dispute", now);
        }
      }
    }
  }

  return {
    /** The IDs of the purchases that count, or an empty list. */
    eligible: async (email, now) => (await store.unclaimedFor(email))
      .filter(row => evaluateMembership({ ...row, authorized: 1 }, now).hasAccess)
      .map(row => row.subscription_id),

    /**
     * Asks Stripe what is true now, rather than trusting that every message about a
     * payment, cancellation, refund or dispute arrived. Throws if Stripe cannot say.
     */
    async refresh(email, now) {
      const found = new Set((await store.unclaimedFor(email)).map(row => row.subscription_id));
      for (const session of await stripe.completedCheckoutsBy(email)) {
        if (config.paymentLinks.has(idOf(session.payment_link))) found.add(idOf(session.subscription));
      }
      for (const subscriptionId of found) {
        if (await reconcileSubscription({ stripe, store, config, subscriptionId, now })) await recordReturns(subscriptionId, now);
      }
    }
  };
}
