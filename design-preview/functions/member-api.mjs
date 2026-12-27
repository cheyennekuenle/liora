import { memberApi } from "../../src/members/netlify.mjs";

// Deploy previews answer only that accounts belong to the live address.
export default memberApi;

export const config = {
  path: "/api/members/*",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
