// The owner's door: an invitation once, then a passkey and an authenticator code.
// Nothing typed here is kept in browser storage.
import { $, announce, button, field, h, mark, s } from "/assets/js/dom.js";
import { alignment } from "/assets/js/art.js";

const UNREACHABLE = "Liora could not be reached. Check your connection and try again.";
const PROBLEMS = {
  invitation_refused: "That invitation does not match, or it has already been used. Check the whole code and try again.",
  too_many_tries: "Too many tries. Wait five minutes, then try again.",
  passkey_refused: "That passkey was not accepted. Use the one you created for Liora.",
  code_refused: "That code was not accepted. Each code works once, so wait for your app to show the next one.",
  start_again: "That step took too long or was already used. Start again from here.",
  not_enrolled: "No owner has been enrolled yet."
};

export async function api(path, body) {
  try {
    const response = await fetch(`/api/owner/${path}`, {
      method: body ? "POST" : "GET", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body)
    });
    const json = response.headers.get("content-type")?.startsWith("application/json");
    return { ok: response.ok && json, ...(json ? await response.json() : {}) };
  } catch {
    return { ok: false };
  }
}
const problem = result => PROBLEMS[result.error] ?? UNREACHABLE;

/* Browsers exchange passkey data as bytes; the API uses base64url text. */
const toBytes = text => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
const toText = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
function describe(credential, names) {
  const response = Object.fromEntries(names.map(name => [name, credential.response[name] && toText(credential.response[name])]));
  return { id: credential.id, rawId: toText(credential.rawId), type: credential.type, clientExtensionResults: {}, response };
}
const createPasskey = async options => describe(await navigator.credentials.create({
  publicKey: { ...options, challenge: toBytes(options.challenge), user: { ...options.user, id: toBytes(options.user.id) } }
}), ["clientDataJSON", "attestationObject"]);
const usePasskey = async options => describe(await navigator.credentials.get({
  publicKey: { ...options, challenge: toBytes(options.challenge) }
}), ["clientDataJSON", "authenticatorData", "signature", "userHandle"]);

const STEPS = ["Invitation", "Passkey", "Authenticator", "Sign in"];
function show(title, lead, content, { step = null, error = null } = {}) {
  const heading = h("h1", { tabindex: "-1" }, title);
  $("#step").replaceChildren(heading, lead && h("p", { class: "lead" }, lead), ...content.filter(Boolean),
    h("p", { class: "error", id: "problem", hidden: !error }, error));
  $("#phases").hidden = step === null;
  $("#phases").setAttribute("aria-label", step === null ? "" : `Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`);
  $("#phases").replaceChildren(...(step === null ? [] : STEPS.map((_, i) => h("span", { class: i < step ? "past" : i === step ? "now" : "" }))));
  ($("#step input") ?? heading).focus({ preventScroll: true });
  announce(error ?? title);
}
function report(text) {
  $("#problem").textContent = text;
  $("#problem").hidden = false;
  announce(text);
}
/** Runs one action with its button disabled, so nothing is sent twice. */
async function busy(control, work) {
  $("#problem").hidden = true;
  control.disabled = true;
  try { await work(); } finally { control.disabled = false; }
}
function form(input, label, onsubmit, options) {
  const send = h("button", { class: "btn gold large" }, label);
  return h("form", { novalidate: true, on: { submit: event => { event.preventDefault(); busy(send, () => onsubmit(input.value)); } } },
    field(options.label, input, { hint: options.hint }), send);
}
const codeInput = () => h("input", {
  class: "input code", type: "text", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 7, spellcheck: "false"
});
const digits = value => value.replace(/\s/gu, "");
const canUsePasskeys = () => typeof PublicKeyCredential === "function";

function invitationStep(error) {
  const input = h("input", { class: "input", type: "password", maxlength: 256, autocomplete: "off", spellcheck: "false" });
  show("You are expected.", "Liora has one owner. Enter your private invitation to make this sky yours. No email or membership is needed.", [
    form(input, "Open my invitation", async invitation => {
      const result = await api("enroll/begin", { invitation });
      if (result.ok) passkeyStep(result.options); else report(problem(result));
    }, { label: "Invitation code", hint: "It works once." })
  ], { step: 0, error });
}

function passkeyStep(options) {
  show("Create your passkey.", "Your device confirms it is you with your face, fingerprint or screen lock. Those never leave your device.", [
    button("Create passkey", "gold large", event => busy(event.currentTarget, async () => {
      let credential;
      try {
        credential = await createPasskey(options);
      } catch {
        return report("No passkey was created. Try again when you are ready.");
      }
      const result = await api("enroll/passkey", { credential });
      if (result.ok) authenticatorStep(result);
      else if (result.error) invitationStep(problem(result));
      else report(UNREACHABLE);
    }))
  ], { step: 1 });
}

function authenticatorStep({ secret, uri, qr }) {
  const picture = s("svg", { class: "qr", viewBox: `0 0 ${qr.size} ${qr.size}`, role: "img", "aria-label": "QR code for your authenticator app", "shape-rendering": "crispEdges" }, s("path", { d: qr.path }));
  show("Pair your authenticator.", "Scan this with an authenticator app, then enter the six digits it shows.", [
    h("div", { class: "panel pairing" }, picture, h("div", { class: "stack" },
      h("p", { class: "hint" }, "On this phone already? ", h("a", { href: uri }, "Open your authenticator app"), ", or type this key into it."),
      h("code", {}, secret.match(/.{1,4}/gu).join(" ")),
      h("p", { class: "hint" }, "Shown only now. Keep it private."))),
    form(codeInput(), "Confirm the code", async code => {
      const result = await api("enroll/authenticator", { code: digits(code) });
      if (result.ok) signInStep({ enrolled: true });
      else if (result.error === "code_refused") report("That code did not match. Check that your device's clock is set automatically, then enter the current code.");
      else if (result.error) invitationStep(problem(result));
      else report(UNREACHABLE);
    }, { label: "Six-digit code" })
  ], { step: 2 });
}

function signInStep({ enrolled = false, invited = false, error } = {}) {
  show(enrolled ? "It is yours." : "Welcome back.",
    enrolled ? "Your invitation is spent and your keys are set. Sign in once to open My Universe." : "Your passkey first, then a code from your authenticator.", [
      h("div", { class: "row" },
        button("Continue with passkey", "gold large", event => busy(event.currentTarget, async () => {
          const start = await api("sign-in/options", {});
          if (!start.ok) return report(problem(start));
          let credential;
          try {
            credential = await usePasskey(start.options);
          } catch {
            return report("No passkey was used. Try again when you are ready.");
          }
          const result = await api("sign-in/passkey", { credential });
          if (result.ok) codeStep(enrolled); else report(problem(result));
        })),
        invited && button("Use a new invitation", "plain", () => invitationStep()))
    ], { step: enrolled ? 3 : null, error });
}

function codeStep(enrolled) {
  show("One more light.", "Enter the six digits your authenticator shows now.", [
    form(codeInput(), "Open My Universe", async code => {
      const result = await api("sign-in/code", { code: digits(code) });
      // The part after # only says which page of My Universe to return to.
      if (result.ok) location.replace(`/universe/${location.hash}`);
      else if (result.error === "start_again") signInStep({ enrolled, error: problem(result) });
      else report(problem(result));
    }, { label: "Six-digit code", hint: enrolled ? "Wait for a new code. The one you just used will not work twice." : null })
  ], { step: enrolled ? 3 : null });
}

async function open() {
  const status = await api("status");
  const enter = h("a", { class: "btn gold large", href: "/universe/" }, status.state === "open" ? "Open My Universe" : "See the sample My Universe");
  if (!status.ok) show("A cloud passed over.", UNREACHABLE, [button("Try again", "gold large", open)]);
  else if (status.state === "elsewhere") show("This is a preview.", "The owner signs in only at Liora's own address, because a passkey belongs to the address where it was made.", [enter]);
  else if (status.state === "open") show("You are signed in.", "Your universe is open.", [enter]);
  else if (status.state === "closed") show("The door is resting.", "There is no open invitation, so nobody can enroll or sign in.", []);
  else if (!canUsePasskeys()) show("This browser cannot use passkeys.", "Open this page in an up-to-date browser on a device with a screen lock.", []);
  else if (status.state === "invitation") invitationStep();
  else signInStep({ invited: status.invited });
}

$("#mark").prepend(mark());
$("#art").append(alignment());
await open();
