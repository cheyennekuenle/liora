/**
 * Serves the customers' door to anyone, their My Universe to paid members, and
 * the administration page to the owner. My Universe is the existing page from
 * design-preview/, read as it is and given one different first script.
 */
import { withheld } from "../owner/pages.mjs";
import { closedResponse } from "../security/closed-response.mjs";

const TYPES = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
  "img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const ASSET = /^\/members\/[a-z-]+\.(?:css|js)$/u;
/** Parts of the open workspace, and of the owner's administration, rather than of the door. */
const WORKSPACE = /^\/members\/(?:start|saving|records|controls)\.js$/u;
const ADMINISTRATION = "/members/administration.js";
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

/**
 * Where a customer without access goes instead of My Universe. Someone who has paid
 * sees their own membership, so that waiting never looks like a reason to pay twice.
 */
export function doorFor({ access, state }) {
  if (access !== "closed" || state === "unavailable") return "/members/";
  return state === "awaiting_approval" || state === "renewal_pending" ? "/account" : "/pricing";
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
 * `membership(request)` returns { access, state }: access is "signed_out", "closed" or "open".
 * `isOwner(request)` is the only thing that opens administration.
 */
export function createMemberPages({ read, membership, isOwner, log = event => console.error(JSON.stringify({ event })) }) {
  async function route(request) {
    const { pathname } = new URL(request.url), { method } = request;
    if (method !== "GET" && method !== "HEAD") return null;
    // The same page for both. /members/join/ is where buyers create their account, and opening it proves nothing.
    if (/^\/members(?:\/|\/join\/?)?$/u.test(pathname)) return respond(await read("members", "/index.html"), "html", "no-store", method);
    if (pathname === "/members/universe" || pathname === "/members/universe/") {
      const found = await membership(request);
      if (found.access !== "open") return sendTo(doorFor(found));
      const page = connectSaving(new TextDecoder().decode(await read("design", "/universe/index.html")), "member")
        .replace("</head>", '<link rel="stylesheet" href="/owner/owner.css">\n</head>');
      return respond(page, "html", "private, no-store", method);
    }
    if (pathname === "/administration" || pathname === "/administration/") {
      return await isOwner(request) ? respond(await read("members", "/administration.html"), "html", "private, no-store", method) : sendTo("/owner/");
    }
    if (!ASSET.test(pathname)) return null;
    if (pathname === ADMINISTRATION || WORKSPACE.test(pathname)) {
      const access = await isOwner(request) ? "open" : pathname === ADMINISTRATION ? "signed_out" : (await membership(request)).access;
      return access === "open" ? respond(await read("members", pathname.replace("/members", "")), "js", "private, no-store", method) : withheld(access);
    }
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
