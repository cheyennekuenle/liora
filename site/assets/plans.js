/**
 * Public membership details. Contains no secrets.
 *
 * These are live links that charge real cards. The owner opened checkout on
 * 2026-12-27. Set CHECKOUT_OPEN to false to close it again.
 */
export const CHECKOUT_OPEN = true;

/** Where customers sign in. */
export const SIGN_IN_URL = "/members/";

/** Where buyers create their account after paying. */
export const JOIN_URL = "/members/join/";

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
