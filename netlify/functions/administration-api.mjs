import { administrationApi } from "../../src/members/netlify.mjs";

// The owner's customer list. Every request needs the owner's own session.
export default administrationApi;

export const config = {
  path: "/api/administration/*",
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
