/**
 * Sends Liora's one-time codes through Brevo's transactional API. It only sends:
 * no Brevo contact, list, template or setting is read or changed.
 */
const ENDPOINT = "https://api.brevo.com/v3/smtp/email";

const MESSAGES = {
  verify: ({ code, host }) => ({
    subject: "Your Liora code",
    text: `Your code is ${code}\n\nEnter it on ${host} to confirm this email address. It works once, for 15 minutes.\n\nIf you did not ask for this, you can ignore it. Liora will never ask you to send this code to anyone.`
  }),
  known: ({ host }) => ({
    subject: "You already have a Liora account",
    text: `Someone asked to create a Liora account with this email address, which already has one.\n\nIf it was you, go to ${host}/members/ and choose "Continue with passkey". If you have just paid for a membership, sign in first, then connect it at ${host}/activate. If you have lost your passkey or authenticator, contact Liora.\n\nIf it was not you, there is nothing to do.`
  }),
  claim: ({ code, host }) => ({
    subject: "Activate your Liora membership",
    text: `Your activation code is ${code}\n\nEnter it on ${host}/activate to connect your purchase to your Liora account. It works once, for 10 minutes.\n\nIf you did not ask for this, you can ignore it.`
  })
};

export function createMailer({ apiKey, from, host, fetch: send = (...args) => fetch(...args) }) {
  return async function mail(kind, { to, code }) {
    const { subject, text } = MESSAGES[kind]({ code, host });
    const response = await send(ENDPOINT, {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: { name: "Liora", email: from }, to: [{ email: to }], subject, textContent: text }),
      signal: AbortSignal.timeout(10000)
    });
    await response.body?.cancel();
    // The status only: Brevo's reply could repeat the address.
    if (!response.ok) throw new Error(`Email service answered ${response.status}`);
  };
}
