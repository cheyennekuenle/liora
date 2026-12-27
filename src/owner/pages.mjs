/**
 * Serves the owner's sign-in page to anyone, and My Universe only to the owner.
 *
 * My Universe's page is read from design-preview/ as it is. Its styles, skies and
 * fonts are open to anyone, because the sign-in pages wear them too. Its scripts
 * are the workspace itself, so they are released only to the owner and to members
 * with access. No other design page is served.
 */
import { reply } from "../billing/http.mjs";
import { closedResponse } from "../security/closed-response.mjs";

const TYPES = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml", webp: "image/webp", woff2: "font/woff2"
};
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
  "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DESIGN_ASSET = /^\/assets\/(?:(?:css|js|js\/views|sky|fonts)\/[a-z0-9-]+\.(?:css|js|webp|woff2)|favicon\.svg)$/u;
/** Every script is part of the workspace except these, which the sign-in pages need. */
const OPEN_SCRIPT = /^\/assets\/js\/(?:boot|dom|art|model|dates|time)\.js$/u;
const OWNER_ASSET = /^\/owner\/(?:owner\.css|owner\.js|universe\.js)$/u;
const CONNECTION = '<link rel="stylesheet" href="/owner/owner.css">\n<script type="module" src="/owner/universe.js"></script>\n</head>';

function respond(body, type, cache, method) {
  const headers = new Headers(closedResponse("GET").headers);
  headers.set("Content-Type", TYPES[type]);
  headers.set("Content-Security-Policy", POLICY);
  headers.set("Cache-Control", cache);
  return new Response(method === "HEAD" ? null : body, { headers });
}

function toSignIn() {
  const headers = new Headers(closedResponse("GET").headers);
  headers.set("Location", "/owner/");
  return new Response(null, { status: 303, headers });
}

/** Adds the owner's session controls without editing the page itself. */
export function connectUniverse(html) {
  if (html.split("</head>").length !== 2) throw new Error("Unexpected My Universe page");
  return html.replace("</head>", CONNECTION);
}

/** The answer to someone who asks for part of the workspace without access to it. */
export const withheld = access =>
  (access === "closed" ? reply(403, { error: "membership_required" }) : reply(401, { error: "sign_in_required" }));

/**
 * `read(folder, path)` returns a file from "owner" or "design".
 * `isOwner(request)` is the only thing that opens My Universe here.
 * `memberAccess(request)` returns "signed_out", "closed" or "open", and opens only the scripts.
 */
export function createOwnerPages({ read, isOwner, memberAccess = async () => "signed_out", log = event => console.error(JSON.stringify({ event })) }) {
  async function route(request) {
    const { pathname } = new URL(request.url);
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") return null;

    if (pathname === "/owner" || pathname === "/owner/") {
      return respond(await read("owner", "/owner/index.html"), "html", "no-store", method);
    }
    if (pathname === "/universe" || pathname === "/universe/") {
      if (!await isOwner(request)) return toSignIn();
      const page = connectUniverse(new TextDecoder().decode(await read("design", "/universe/index.html")));
      return respond(page, "html", "private, no-store", method);
    }
    const folder = OWNER_ASSET.test(pathname) ? "owner" : DESIGN_ASSET.test(pathname) ? "design" : null;
    if (!folder) return null;
    if (folder === "design" && pathname.endsWith(".js") && !OPEN_SCRIPT.test(pathname)) {
      const access = await isOwner(request) ? "open" : await memberAccess(request);
      // Never stored, so nothing between Liora and one person can hand it to another.
      return access === "open" ? respond(await read(folder, pathname), "js", "private, no-store", method) : withheld(access);
    }
    const response = respond(await read(folder, pathname), pathname.split(".").at(-1), "public, max-age=0, must-revalidate", method);
    // Held at the edge until the next deploy, so scripts never mix versions.
    response.headers.set("Netlify-CDN-Cache-Control", "public, durable, max-age=31536000");
    return response;
  }

  return {
    async fetch(request) {
      try {
        return await route(request) ?? closedResponse(request.method);
      } catch {
        log("owner_page_failed");
        return closedResponse(request.method);
      }
    }
  };
}
