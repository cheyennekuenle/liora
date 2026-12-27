import { memberPages } from "../../src/members/netlify.mjs";

// Deploy previews show these pages with invented samples. Nobody can register or sign in here.
export default memberPages;

export const config = {
  path: ["/members", "/members/*", "/administration", "/administration/*"],
  includedFiles: ["../../members/public/**", "../../design-preview/public/universe/**"]
};
