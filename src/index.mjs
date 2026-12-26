import { closedResponse } from "./security/closed-response.mjs";

// No routes, assets, user records, or account connections are enabled yet.
// All requests are denied until the authentication layer has been implemented.
export default {
  async fetch(request) {
    return closedResponse(request.method);
  }
};
