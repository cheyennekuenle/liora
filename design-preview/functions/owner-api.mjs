import { ownerApi } from "../../src/owner/netlify.mjs";

// Deploy previews answer only that owner sign-in belongs to the live address.
export default ownerApi;

export const config = {
  path: "/api/owner/*",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
