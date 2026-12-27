import { vaultApi } from "../../src/members/netlify.mjs";

// Encrypted saving for the owner and for paid members. See docs/phase-5-customers.md.
export default vaultApi;

export const config = {
  path: "/api/vault/*",
  rateLimit: { windowLimit: 240, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
