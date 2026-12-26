/** Same-origin calls to Liora billing. Nothing is kept in browser storage. */
import { SIGN_IN_URL } from "./plans.js";

export async function api(path, body) {
  try {
    const response = await fetch(`/api/billing${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body && JSON.stringify(body),
      cache: "no-store"
    });
    const json = response.headers.get("content-type")?.startsWith("application/json");
    return { status: response.status, data: json ? await response.json() : null };
  } catch {
    return { status: 0, data: null };
  }
}

export const date = ms =>
  new Intl.DateTimeFormat("en-CA", { dateStyle: "long" }).format(new Date(ms));

export const money = (minor, currency) => {
  const format = new Intl.NumberFormat("en-CA", { style: "currency", currency, currencyDisplay: "code" });
  return format.format(minor / 10 ** format.resolvedOptions().maximumFractionDigits);
};

export function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

/** Explains why the visitor cannot continue, in place of the page's controls. */
export function explainGate(node, status) {
  if (status === 401 && SIGN_IN_URL) {
    node.replaceChildren(element("p", "Sign in to continue."), element("a", "Sign in", { href: SIGN_IN_URL, class: "button" }));
  } else if (status === 401 || status === 503) {
    node.replaceChildren(element("p", "Member sign-in has not opened yet. This page will work once it does."));
  } else {
    node.replaceChildren(element("p", "Liora could not be reached. Check your connection and reload the page."));
  }
  node.hidden = false;
}
