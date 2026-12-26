/**
 * Public membership details. Contains no secrets.
 *
 * These are live links that charge real cards. Keep CHECKOUT_OPEN false until
 * the full purchase, activation and cancellation journey has been verified.
 */
export const CHECKOUT_OPEN = false;

/** Set to the sign-in page path once customer sign-in exists. */
export const SIGN_IN_URL = null;

export const PLANS = {
  celestial: {
    name: "Celestial",
    month: { price: "$9.99", checkout: "https://buy.stripe.com/8x2fZh844b8V1qv4UOeZ209" },
    year: { price: "$79.99", perMonth: "$6.67", checkout: "https://buy.stripe.com/aFabJ1gAA90N0mrcngeZ208" }
  },
  infinity: {
    name: "Infinity",
    month: { price: "$19.99", checkout: "https://buy.stripe.com/dRm8wPgAAdh36KP1ICeZ207" },
    year: { price: "$159.99", perMonth: "$13.33", checkout: "https://buy.stripe.com/9B6dR9dooccZc59drkeZ206" }
  }
};

export const planName = (tier, interval) =>
  tier ? `${PLANS[tier].name}, billed ${interval === "year" ? "annually" : "monthly"}` : "Unrecognised plan";
