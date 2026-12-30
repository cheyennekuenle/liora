import { readFile } from "node:fs/promises";
import { createInfinity } from "../../src/infinity/entitlements.mjs";
import { setup } from "../../src/members/netlify.mjs";

export default createInfinity({
  services: setup,
  read: file => readFile(`${process.cwd()}/design-preview/public/infinity/tools/${file}`)
});

export const config = {
  path: "/infinity/*",
  includedFiles: ["../../design-preview/public/infinity/tools/**"]
};
