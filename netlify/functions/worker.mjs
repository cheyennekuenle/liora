import worker from "../../src/index.mjs";

// Runs the Worker's fetch handler on Netlify for every path.
export default (request) => worker.fetch(request);

export const config = { path: "/*" };
