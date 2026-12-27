// The owner's separate login. Nothing typed here is kept in browser storage.
import { $, announce, field, h, mark } from "/assets/js/dom.js";
import { alignment } from "/assets/js/art.js";

const UNREACHABLE = "Liora could not be reached. Check your connection and try again.";
const PROBLEMS = {
  refused: "Those details were not accepted. Check all three and use a new code. After five tries, wait five minutes.",
  elsewhere: "This is a preview. Sign in at Liora's own address.",
  closed: "This login is not set up yet."
};

const input = (type, autocomplete, rest) => h("input", { class: "input", type, autocomplete, required: true, spellcheck: "false", autocapitalize: "none", ...rest });
const email = input("email", "username", { maxlength: 254 });
const password = input("password", "current-password", { maxlength: 256 });
const code = input("text", "one-time-code", { class: "input code", inputmode: "numeric", maxlength: 7 });
const send = h("button", { class: "btn gold large" }, "Sign in");
const problem = h("p", { class: "error", hidden: true });

function report(text) {
  problem.textContent = text;
  problem.hidden = false;
  announce(text);
}

async function signIn() {
  let response, result;
  try {
    response = await fetch("/owner-login", {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.value, password: password.value, code: code.value.replace(/\s/gu, "") })
    });
    if (response.status === 429) return report("Too many tries. Wait a minute, then try again.");
    result = await response.json();
  } catch {
    return report(UNREACHABLE);
  }
  if (response.ok && result.open) return location.replace("/universe/");
  code.value = "";
  report(PROBLEMS[result.error] ?? UNREACHABLE);
}

$("#mark").prepend(mark());
$("#art").append(alignment());
$("#step").replaceChildren(h("h1", {}, "Welcome back."),
  h("form", { novalidate: true, on: { submit: async event => {
    event.preventDefault();
    problem.hidden = true;
    send.disabled = true;
    try { await signIn(); } finally { send.disabled = false; }
  } } }, field("Email address", email), field("Password", password), field("Six-digit code", code, { hint: "From the authenticator app you paired with Liora." }), send), problem);
email.focus({ preventScroll: true });
