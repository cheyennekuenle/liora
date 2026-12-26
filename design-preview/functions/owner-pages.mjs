import { ownerPages } from "../../src/owner/netlify.mjs";

// Deploy previews show the sign-in page. /universe/ and the design's assets are
// already published here as static sample pages, so they are not handled again.
export default ownerPages;

export const config = {
  path: ["/owner", "/owner/*"],
  includedFiles: ["../../owner/public/**"]
};
