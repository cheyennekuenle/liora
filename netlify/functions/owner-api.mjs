import { ownerApi } from "../../src/owner/netlify.mjs";

// The owner's enrollment and sign-in. See docs/phase-4-owner.md.
export default ownerApi;

export const config = {
  path: "/api/owner/*",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
