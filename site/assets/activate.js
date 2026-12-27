import { api, explainGate } from "./api.js";
import { JOIN_URL } from "./plans.js";

const $ = id => document.getElementById(id);
const error = $("error");

function show(id) {
  for (const part of ["gate", "email-form", "code-form", "done"]) $(part).hidden = part !== id;
  error.textContent = "";
}

/** Runs one request with the form's button disabled, to stop double sends. */
async function submit(form, path, body) {
  const button = form.querySelector(".button");
  button.disabled = true;
  error.textContent = "";
  const result = await api(path, body);
  button.disabled = false;
  if (result.status === 401) {
    show("gate");
    explainGate($("gate"), 401);
  }
  return result;
}

$("email-form").addEventListener("submit", async event => {
  event.preventDefault();
  const { status } = await submit(event.target, "/claims", { email: $("email").value });
  if (status === 202) {
    show("code-form");
    $("code").focus();
  } else if (status !== 401) {
    error.textContent = {
      400: "That email address does not look right. Check it and try again.",
      429: "Too many codes have been requested. Wait an hour, then try again.",
      503: "Codes cannot be sent at the moment. Your purchase is safe. Try again later."
    }[status] ?? "The code could not be sent. Check your connection and try again.";
  }
});

$("code-form").addEventListener("submit", async event => {
  event.preventDefault();
  const { status } = await submit(event.target, "/claims/confirm", { code: $("code").value });
  if (status === 200) {
    const { data } = await api("/membership");
    show("done");
    $("done-text").textContent = data?.membership?.hasAccess
      ? "Your membership is open."
      : "Liora will now review it. Your membership page shows when it opens.";
    $("done").querySelector("h2").focus();
  } else if (status !== 401) {
    error.textContent = {
      400: "That code is not valid. Check it, or request a new one. Codes stop working after 10 minutes or 5 tries.",
      409: "This purchase is already connected to an account."
    }[status] ?? "The code could not be checked. Check your connection and try again.";
  }
});

$("restart").addEventListener("click", () => {
  show("email-form");
  $("code").value = "";
  $("email").focus();
});

// Stripe sends buyers here. Someone signed in connects the purchase to the account
// they have. Everyone else goes on to create one, where the payment is checked.
const { status } = await api("/membership");
if (status === 200) show("email-form");
else if (status === 401 || status === 503) location.replace(JOIN_URL);
else explainGate($("gate"), status);
