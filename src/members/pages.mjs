/**
 * Serves the customers' door to anyone, their My Universe to paid members, and
 * the administration page to the owner. My Universe is the existing page from
 * design-preview/, read as it is and given one different first script.
 */
import { closedResponse } from "../security/closed-response.mjs";

const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
  "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const ASSET = /^\/members\/[a-z-]+\.(?:css|js)$/u;
const APP = '<script type="module" src="/assets/js/app.js"></script>';
const START = '<script type="module" src="/members/start.js"></script>';
const OWNER_CONTROLS = '<script type="module" src="/owner/universe.js"></script>\n';

function respond(body, type, cache, method) {
  const headers = new Headers(closedResponse("GET").headers);
  headers.set("Content-Type", TYPES[type]);
  headers.set("Content-Security-Policy", POLICY);
  headers.set("Cache-Control", cache);
  return new Response(method === "HEAD" ? null : body, { headers });
}
function sendTo(location) {
  const headers = new Headers(closedResponse("GET").headers);
  headers.set("Location", location);
  return new Response(null, { status: 303, headers });
}

/** Loads what is saved before the unchanged app starts. `scope` is "owner" or "member". */
export function connectSaving(html, scope) {
  if (html.split(APP).length !== 2 || html.split("<html ").length !== 2) throw new Error("Unexpected My Universe page");
  return html.replace(APP, START).replace(OWNER_CONTROLS, "").replace("<html ", `<html data-vault="${scope}" `);
}

/** Adds saving to the owner's page after the existing code has decided to release it. */
export async function withOwnerSaving(request, response) {
  const path = new URL(request.url).pathname;
  if (request.method !== "GET" || response.status !== 200 || !/^\/universe\/?$/u.test(path)) return response;
  return new Response(connectSaving(await response.text(), "owner"), { headers: response.headers });
}

/**
 * `membership(request)` returns "signed_out", "closed" or "open".
 * `isOwner(request)` is the only thing that opens administration.
 */
export function createMemberPages({ read, membership, isOwner, log = event => console.error(JSON.stringify({ event })) }) {
  async function route(request) {
    const { pathname } = new URL(request.url), { method } = request;
    if (method !== "GET" && method !== "HEAD") return null;
    if (pathname === "/members" || pathname === "/members/") return respond(await read("members", "/index.html"), "html", "no-store", method);
    if (pathname === "/members/universe" || pathname === "/members/universe/") {
      if (await membership(request) !== "open") return sendTo("/members/");
      const page = connectSaving(new TextDecoder().decode(await read("design", "/universe/index.html")), "member")
        .replace("</head>", '<link rel="stylesheet" href="/owner/owner.css">\n</head>');
      return respond(page, "html", "private, no-store", method);
    }
    if (pathname === "/administration" || pathname === "/administration/") {
      return await isOwner(request) ? respond(await read("members", "/administration.html"), "html", "private, no-store", method) : sendTo("/owner/");
    }
    if (!ASSET.test(pathname)) return null;
    return respond(await read("members", pathname.replace("/members", "")), pathname.split(".").at(-1), "public, max-age=0, must-revalidate", method);
  }
  return {
    async fetch(request) {
      try {
        return await route(request) ?? closedResponse(request.method);
      } catch {
        log("member_page_failed");
        return closedResponse(request.method);
      }
    }
  };
}
