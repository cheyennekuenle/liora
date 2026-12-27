import worker from "../../src/index.mjs";

// Used by Netlify deploy previews only (see [context.deploy-preview] in netlify.toml).
// Static design files are served first; every other path still reaches the
// unchanged Liora Worker and receives its fail-closed 503.
export default (request) => worker.fetch(request);

// The excluded paths belong to the other functions beside this file.
export const config = {
  path: "/*",
  excludedPath: ["/api/owner/*", "/owner", "/owner/*",
    "/api/members/*", "/api/administration/*", "/members", "/members/*", "/administration", "/administration/*"],
  preferStatic: true
};
