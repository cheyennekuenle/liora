/**
 * Serves the owner's sign-in page to anyone, and My Universe only to the owner.
 *
 * My Universe's page is read from design-preview/ as it is. The styles, skies
 * and scripts it uses hold no private data and are public in the repository, so
 * they are served without a session and can be cached. No other design page is.
 */
import { closedResponse } from "../security/closed-response.mjs";

const TYPES = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml", webp: "image/webp", woff2: "font/woff2"
};
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
  "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const DESIGN_ASSET = /^\/assets\/(?:(?:css|js|js\/views|sky|fonts)\/[a-z0-9-]+\.(?:css|js|webp|woff2)|favicon\.svg)$/u;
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

/**
 * `read(folder, path)` returns a file from "owner" or "design".
 * `isOwner(request)` is the only thing that opens My Universe.
 */
export function createOwnerPages({ read, isOwner, log = event => console.error(JSON.stringify({ event })) }) {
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
