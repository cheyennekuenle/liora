import { administrationApi } from "../../src/members/netlify.mjs";

// Deploy previews answer only that administration belongs to the live address.
export default administrationApi;

export const config = {
  path: "/api/administration/*",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
