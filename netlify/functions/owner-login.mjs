import { ownerLogin } from "../../src/owner-login/netlify.mjs";

// The owner's separate login: email address, password and authenticator code.
// Nothing links here.
export default ownerLogin;

export const config = {
  path: ["/owner-login", "/owner-login/*"],
  includedFiles: ["../../owner-login/public/**"],
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] }
};
