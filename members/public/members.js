// The customers' door: sign in, or, after paying, join with an email code, a passkey and an authenticator.
// The server decides who has paid. Nothing in this page's address counts as proof.
// Nothing typed here is kept in browser storage.
import { $, announce, button, field, h, mark, s } from "/assets/js/dom.js";
import { alignment } from "/assets/js/art.js";
import * as live from "/members/api.js";

let door = live, rehearsing = false;
const JOIN = "/members/join/", buying = `${location.pathname.replace(/\/$/u, "")}/` === JOIN;
const UNREACHABLE = "Liora could not be reached. Check your connection and try again.";
const PROBLEMS = {
  invalid_email: "That email address does not look right. Check it and try again.",
  email_unavailable: "New accounts are not open yet, because Liora cannot send email at the moment.",
  memberships_unavailable: "New accounts cannot be opened at the moment, because Liora cannot check payments. If you have paid, your purchase is safe. Try again later.",
  payment_required: "No paid membership is waiting for that address. If you have just paid, wait a minute and start again. Otherwise, choose a membership first.",
  too_many_codes: "Too many codes have been requested. Wait an hour, then try again.",
  too_many_tries: "Too many tries. Wait five minutes, then try again.",
  passkey_refused: "That passkey was not accepted. Use the one you created for your Liora account.",
  code_refused: "That code was not accepted. Check it and try again.",
  start_again: "That step took too long or was tried too often. Start again from here."
};
const problem = (result) => PROBLEMS[result.error] ?? UNREACHABLE;

const STEPS = ["Email", "Confirm", "Passkey", "Authenticator"];
function show(title, lead, content, { step = null, error = null } = {}) {
  const heading = h("h1", { tabindex: "-1" }, title);
  $("#step").replaceChildren(heading, ...[lead && h("p", { class: "lead" }, lead), rehearsing && h("p", { class: "rehearsing" }, "Rehearsal. Nothing you type is sent or kept, and any code works."), ...content].filter(Boolean),
    h("p", { class: "error", id: "problem", hidden: !error }, error));
  $("#phases").hidden = step === null;
  $("#phases").setAttribute("aria-label", step === null ? "" : `Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`);
  $("#phases").replaceChildren(...(step === null ? [] : STEPS.map((_, i) => h("span", { class: i < step ? "past" : i === step ? "now" : "" }))));
  ($("#step input") ?? heading).focus({ preventScroll: true }); announce(error ?? title);
}
function report(text) { $("#problem").textContent = text; $("#problem").hidden = false; announce(text); }
/** Runs one action with its button disabled, so nothing is sent twice. */
async function busy(control, work) { $("#problem").hidden = true; control.disabled = true; try { await work(); } finally { control.disabled = false; } }
const act = (label, kind, work) => button(label, kind, (event) => busy(event.currentTarget, work));
function form(input, label, onsubmit, options) {
  const send = h("button", { class: "btn gold large" }, label);
  return h("form", { novalidate: true, on: { submit: (event) => { event.preventDefault(); busy(send, () => onsubmit(input.value)); } } }, field(options.label, input, { hint: options.hint }), send);
}
const link = (label, href, kind = "line large") => h("a", { class: `btn ${kind}`, href }, label);
const codeInput = (length) => h("input", { class: `input code ${length > 6 ? "long" : ""}`, type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: length + 1, spellcheck: "false" });
/** The server opens My Universe, or sends an unpaid customer to memberships. The part after # only says which page to return to. */
const enter = () => location.replace(`/members/universe/${location.hash}`);

function emailStep(error) {
  show("Create your account.", "Accounts open once a membership is paid. Start with the email address you used at checkout, so Liora can find your payment.", [
    form(h("input", { class: "input", type: "email", maxlength: 254, autocomplete: "email", spellcheck: "false" }), "Send my code", async (email) => {
      const result = await door.api("join/begin", { email });
      if (result.ok) confirmStep(email.trim()); else report(problem(result));
    }, { label: "Email you paid with", hint: "It becomes your account's address, and is stored encrypted." }),
    h("div", { class: "row" }, link("Choose a Membership", "/pricing", "plain"), button("I already have an account", "plain", () => signInStep()))
  ], { step: 0, error });
}
function confirmStep(email) {
  show("Look for our letter.", `If a paid membership is waiting for ${email}, an eight-digit code is on its way there.`, [
    form(codeInput(8), "Confirm my email", async (code) => {
      const result = await door.api("join/email", { code });
      if (result.ok) passkeyStep(result.options); else if (["start_again", "payment_required"].includes(result.error)) emailStep(problem(result)); else report(problem(result));
    }, { label: "Code from the email", hint: "It works for 15 minutes. If nothing comes, look in your spam folder. If you have just paid, wait a minute and ask again." }),
    button("Use another address", "plain", () => emailStep())
  ], { step: 1 });
}
function passkeyStep(options) {
  let current = options;
  show("Create your passkey.", "Your device confirms it is you with your face, fingerprint or screen lock. Those never leave your device, and there is no password to remember.", [
    act("Create passkey", "gold large", async () => {
      if (!current) { const next = await door.api("join/passkey/options", {}); if (!next.ok) return next.error ? emailStep(problem(next)) : report(UNREACHABLE); current = next.options; }
      let credential; const used = current; current = null;
      try { credential = await door.createPasskey(used); } catch { return report("No passkey was created. Try again when you are ready."); }
      const result = await door.api("join/passkey", { credential });
      if (result.ok) authenticatorStep(result); else if (result.error === "start_again") emailStep(problem(result)); else report(problem(result));
    })
  ], { step: 2 });
}
function authenticatorStep({ secret, uri, qr }) {
  const picture = s("svg", { class: "qr", viewBox: `0 0 ${qr.size} ${qr.size}`, role: "img", "aria-label": "QR code for your authenticator app", "shape-rendering": "crispEdges" }, s("path", { d: qr.path }));
  show("Pair your authenticator.", "Scan this with an authenticator app, then enter the six digits it shows.", [
    h("div", { class: "panel pairing" }, picture, h("div", { class: "stack" },
      h("p", { class: "hint" }, "On this phone already? ", h("a", { href: uri }, "Open your authenticator app"), ", or type this key into it."),
      h("code", {}, secret.match(/.{1,4}/gu).join(" ")), h("p", { class: "hint" }, "Shown only now. Keep it private."))),
    form(codeInput(6), "Finish", async (code) => {
      const result = await door.api("join/authenticator", { code });
      if (result.ok) open(); else if (result.error === "code_refused") report("That code did not match. Check that your device's clock is set automatically, then enter the current code.");
      else if (result.error && result.error !== "memberships_unavailable") emailStep(problem(result)); else report(problem(result));
    }, { label: "Six-digit code" })
  ], { step: 3 });
}
function signInStep({ joining = true, error } = {}) {
  show("Welcome back.", "Your passkey first, then a code from your authenticator.", [
    h("div", { class: "row" }, act("Continue with passkey", "gold large", async () => {
      const start = await door.api("sign-in/options", {}); if (!start.ok) return report(problem(start));
      let credential; try { credential = await door.usePasskey(start.options); } catch { return report("No passkey was used. Try again when you are ready."); }
      const result = await door.api("sign-in/passkey", { credential });
      if (result.ok) codeStep(joining); else report(problem(result));
    }), joining && link("Choose a Membership", "/pricing", "plain"), joining && button("I have paid and need an account", "plain", () => emailStep()))
  ], { error });
}
function codeStep(joining) {
  show("One more light.", "Enter the six digits your authenticator shows now.", [
    form(codeInput(6), "Sign in", async (code) => {
      const result = await door.api("sign-in/code", { code });
      if (result.ok) open(true); else if (result.error === "start_again") signInStep({ joining, error: problem(result) });
      else report(result.error === "code_refused" ? "That code was not accepted. Each code works once, so wait for your app to show the next one." : problem(result));
    }, { label: "Six-digit code" })
  ]);
}

const STANDING = {
  awaiting_approval: "Your payment is confirmed. Liora is reviewing your membership, and My Universe opens as soon as it is approved.",
  awaiting_payment: "Your membership can open once Stripe confirms the payment. Some payment methods take a few days.",
  renewal_pending: "Your paid period has ended. My Universe opens again once Stripe confirms the renewal.",
  payment_failed: "Your renewal payment did not go through. Update your payment method to open My Universe again.",
  refunded: "This membership was refunded in full, so it has ended.", disputed: "A payment on this membership was disputed, so it has ended."
};
function inside({ email, membership }) {
  const out = act("Sign out", "plain", async () => { const done = await door.api("sign-out", {}); if (!done.ok) return report("You are still signed in, because Liora could not be reached."); sessionStorage.clear(); open(); });
  if (membership?.hasAccess) return show("You are signed in.", "Your universe is open.", [h("div", { class: "row" }, link("Open My Universe", `/members/universe/${location.hash}`, "gold large"), link("Membership", "/account"), out)]);
  if (membership === "unavailable") return show("Your account is ready.", `You are signed in as ${email}. Memberships have not opened yet, so My Universe is still closed. Nothing more is needed from you today.`, [out]);
  if (!membership) return show("Your account is ready.", `You are signed in as ${email}. A membership opens My Universe.`, [h("div", { class: "row" }, link("See memberships", "/pricing", "gold large"), link("I have already paid", "/activate"), out)]);
  show("My Universe is resting.", `${STANDING[membership.state] ?? "This membership has ended."} What you have saved is kept safe.`, [h("div", { class: "row" }, link("Membership and billing", "/account", "gold large"), out)]);
}

/** Someone with an account who comes back from paying still has that purchase to connect. */
const unconnected = (membership) => membership !== "unavailable" && !membership?.hasAccess && membership?.state !== "awaiting_approval";
async function rehearse() { door = await import("/members/rehearsal.js"); rehearsing = true; emailStep(); }
async function open(arriving = false) {
  const status = await door.api("status");
  if (!status.ok) show("A cloud passed over.", UNREACHABLE, [button("Try again", "gold large", () => open())]);
  else if (status.state === "elsewhere") show("This is a preview.", "Accounts open only at Liora's own address, because a passkey belongs to the address where it was made. You can walk through joining here without creating anything.", [act("Walk through joining", "gold large", rehearse)]);
  else if (status.state === "closed") show("The door is resting.", "Customer accounts have not opened yet.", []);
  else if (status.state === "open" && buying && !rehearsing && unconnected(status.membership)) location.replace("/activate");
  else if (status.state === "open") { if (arriving && !rehearsing && status.membership !== "unavailable") enter(); else inside(status); }
  else if (!live.canUsePasskeys()) show("This browser cannot use passkeys.", "Open this page in an up-to-date browser on a device with a screen lock.", []);
  else if (buying && !arriving) emailStep();
  else signInStep({ joining: status.joining });
}

$("#mark").prepend(mark()); $("#art").append(alignment());
await open();
