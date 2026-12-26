import worker from "../../src/index.mjs";

// Runs the Worker's fetch handler on Netlify for every path that is not a
// published page in site/. Everything else keeps the closed response.
export default (request) => worker.fetch(request);

export const config = { path: "/*", preferStatic: true };
