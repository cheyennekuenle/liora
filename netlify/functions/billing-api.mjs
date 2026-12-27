import { billingApi } from "../../src/members/netlify.mjs";

// The existing billing Worker, closed until Stripe is connected. Not rate limited: Stripe retries.
export default billingApi;

export const config = {
  path: "/api/billing/*"
};
