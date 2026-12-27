import { memberPages } from "../../src/members/netlify.mjs";

// The customers' door, their My Universe, and the owner's administration page.
export default memberPages;

export const config = {
  path: ["/members", "/members/*", "/administration", "/administration/*"],
  includedFiles: ["../../members/public/**", "../../design-preview/public/universe/**"]
};
