import worker from "../../src/index.mjs";

// Used by Netlify deploy previews only (see [context.deploy-preview] in netlify.toml).
// Static design files are served first; every other path still reaches the
// unchanged Liora Worker and receives its fail-closed 503.
export default (request) => worker.fetch(request);

export const config = { path: "/*", preferStatic: true };
