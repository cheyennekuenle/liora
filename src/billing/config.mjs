/**
 * Liora-only billing configuration, read from server-side bindings.
 * Anything missing, malformed or duplicated disables billing completely.
 */
const PLANS = [
  ["celestial", "month", "CELESTIAL_MONTHLY"],
  ["celestial", "year", "CELESTIAL_ANNUAL"],
  ["infinity", "month", "INFINITY_MONTHLY"],
  ["infinity", "year", "INFINITY_ANNUAL"]
];

function publicOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value ? value : null;
  } catch {
    return null;
  }
}

/** Returns a frozen configuration, or null when billing must stay closed. */
export function loadBillingConfig(env) {
  const text = name => (typeof env?.[name] === "string" ? env[name] : "");

  const key = /^(?:sk|rk)_(test|live)_[A-Za-z0-9]{8,}$/u.exec(text("LIORA_STRIPE_SECRET_KEY"));
  const webhookSecret = text("LIORA_STRIPE_WEBHOOK_SECRET");
  const origin = publicOrigin(text("LIORA_PUBLIC_URL"));
  if (!key || !/^whsec_[A-Za-z0-9+/=]{8,}$/u.test(webhookSecret) || !origin || !env.LIORA_DB) return null;

  // Live money stays off until the owner turns it on explicitly.
  const livemode = key[1] === "live";
  if (livemode && text("LIORA_STRIPE_LIVE_ENABLED") !== "true") return null;

  const prices = new Map();
  const paymentLinks = new Set();
  for (const [tier, interval, name] of PLANS) {
    const priceId = text(`LIORA_STRIPE_${name}_PRICE_ID`);
    const linkId = text(`LIORA_STRIPE_${name}_PAYMENT_LINK_ID`);
    if (!/^price_[A-Za-z0-9]+$/u.test(priceId) || !/^plink_[A-Za-z0-9]+$/u.test(linkId)) return null;
    prices.set(priceId, Object.freeze({ tier, interval }));
    paymentLinks.add(linkId);
  }
  if (prices.size !== PLANS.length || paymentLinks.size !== PLANS.length) return null;

  return Object.freeze({ secretKey: key[0], webhookSecret, origin, livemode, prices, paymentLinks });
}
