import worker from "../../src/index.mjs";

// Runs the Worker's fetch handler on Netlify for every path that is not a
// published page in site/. Everything else keeps the closed response.
export default (request) => worker.fetch(request);

// The excluded paths belong to the other functions beside this file.
export const config = {
  path: "/*",
  excludedPath: ["/api/owner/*", "/owner", "/owner/*", "/universe", "/universe/*", "/assets/css/*", "/assets/js/*", "/assets/sky/*", "/assets/fonts/*", "/assets/favicon.svg",
    "/api/members/*", "/api/vault/*", "/api/administration/*", "/api/billing/*", "/members", "/members/*", "/administration", "/administration/*", "/owner-login", "/owner-login/*", "/infinity/*"],
  preferStatic: true
};
