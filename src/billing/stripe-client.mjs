/**
 * The few Stripe API calls Liora needs. Responses are the source of truth;
 * webhook bodies are only used to learn which object to look up.
 */
const API = "https://api.stripe.com";
// Pinned so response shapes cannot change underneath this module.
export const STRIPE_API_VERSION = "2026-09-30.endive";
const TIMEOUT_MS = 10000;

export class StripeError extends Error {
  constructor(status) {
    super("Stripe request failed");
    this.status = status;
  }
}

/** Object IDs reach URLs, so only accept Stripe's own ID alphabet. */
export function isStripeId(value, ...prefixes) {
  return typeof value === "string" && value.length <= 255 && /^[A-Za-z0-9_]+$/u.test(value) &&
    prefixes.some(prefix => value.startsWith(`${prefix}_`));
}

/** Expandable fields arrive as an ID or as an object. */
export const idOf = value => (typeof value === "string" ? value : value?.id ?? null);

export function createStripeClient({ secretKey, fetch: send = fetch, api = API }) {
  async function call(method, path, params = {}) {
    const query = new URLSearchParams(params).toString();
    const post = method === "POST";
    let response;
    try {
      response = await send(`${api}${path}${!post && query ? `?${query}` : ""}`, {
        method,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Stripe-Version": STRIPE_API_VERSION,
          ...(post && { "Content-Type": "application/x-www-form-urlencoded" })
        },
        body: post ? query : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch {
      throw new StripeError(0);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new StripeError(response.status);
    }
    return response.json();
  }

  const retrieve = (collection, ...prefixes) => async id => {
    if (!isStripeId(id, ...prefixes)) throw new TypeError("Invalid Stripe ID");
    return call("GET", `/v1/${collection}/${id}`);
  };

  return {
    subscription: retrieve("subscriptions", "sub"),
    checkoutSession: retrieve("checkout/sessions", "cs"),
    invoice: retrieve("invoices", "in"),
    charge: retrieve("charges", "ch", "py"),
    checkoutSessionsFor: async subscription =>
      (await call("GET", "/v1/checkout/sessions", { subscription, limit: "10" })).data,
    completedCheckoutsBy: async email =>
      (await call("GET", "/v1/checkout/sessions", { "customer_details[email]": email, status: "complete", limit: "10" })).data,
    paidInvoicesFor: async subscription =>
      (await call("GET", "/v1/invoices", { subscription, status: "paid", limit: "12" })).data,
    invoicesFor: async subscription =>
      (await call("GET", "/v1/invoices", { subscription, limit: "24" })).data,
    invoicePaymentsFor: async paymentIntent =>
      (await call("GET", "/v1/invoice_payments", {
        "payment[type]": "payment_intent", "payment[payment_intent]": paymentIntent, limit: "10"
      })).data,
    paymentsOf: async invoice =>
      (await call("GET", "/v1/invoice_payments", { invoice, limit: "10" })).data,
    chargesOf: async paymentIntent =>
      (await call("GET", "/v1/charges", { payment_intent: paymentIntent, limit: "10" })).data,
    portalSession: params => call("POST", "/v1/billing_portal/sessions", params)
  };
}
