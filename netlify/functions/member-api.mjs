import { memberApi } from "../../src/members/netlify.mjs";

// Customer registration and sign-in. See docs/phase-5-customers.md.
export default memberApi;

export const config = {
  path: "/api/members/*",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
