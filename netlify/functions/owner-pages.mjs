import { ownerPages } from "../../src/owner/netlify.mjs";

// The sign-in page, and My Universe for the signed-in owner only.
// The rest of design-preview/ is bundled here but never served.
export default ownerPages;

export const config = {
  path: ["/owner", "/owner/*", "/universe", "/universe/*", "/assets/css/*", "/assets/js/*", "/assets/sky/*", "/assets/fonts/*", "/assets/favicon.svg"],
  includedFiles: ["../../owner/public/**", "../../design-preview/public/universe/**", "../../design-preview/public/assets/**"]
};
