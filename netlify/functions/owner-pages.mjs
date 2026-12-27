import { ownerPages } from "../../src/owner/netlify.mjs";
import { memberAccess } from "../../src/members/netlify.mjs";
import { withOwnerSaving } from "../../src/members/pages.mjs";

// The sign-in page, and My Universe for the signed-in owner only. The workspace's
// scripts go to the owner and to members with access, and to nobody else.
// The rest of design-preview/ is bundled here but never served.
// Saving is added only to a page the owner's own check has already released.
export default async (request, context) =>
  withOwnerSaving(request, await ownerPages(request, incoming => memberAccess(incoming, context)));

export const config = {
  path: ["/owner", "/owner/*", "/universe", "/universe/*", "/assets/css/*", "/assets/js/*", "/assets/sky/*", "/assets/fonts/*", "/assets/favicon.svg"],
  includedFiles: ["../../owner/public/**", "../../design-preview/public/universe/**", "../../design-preview/public/assets/**"]
};
