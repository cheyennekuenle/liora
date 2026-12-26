/** Verifies Stripe-Signature against the exact bytes Stripe sent. */
const TOLERANCE_SECONDS = 300;

function fromHex(hex) {
  return Uint8Array.from(hex.match(/../gu), pair => Number.parseInt(pair, 16));
}

export async function verifyStripeSignature({ header, body, secret, nowMs }) {
  if (typeof header !== "string" || header.length > 4096) return false;

  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const [name, value = ""] = part.trim().split("=", 2);
    if (name === "t") {
      if (timestamp !== null || !/^\d{1,12}$/u.test(value)) return false;
      timestamp = value;
    } else if (name === "v1" && /^[0-9a-f]{64}$/u.test(value)) {
      signatures.push(value);
    }
  }
  if (timestamp === null || signatures.length === 0 || signatures.length > 10) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - Number(timestamp)) > TOLERANCE_SECONDS) return false;

  const encoder = new TextEncoder();
  const prefix = encoder.encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + body.length);
  signed.set(prefix);
  signed.set(body, prefix.length);

  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
  );
  // subtle.verify compares in constant time.
  for (const signature of signatures) {
    if (await crypto.subtle.verify("HMAC", key, fromHex(signature), signed)) return true;
  }
  return false;
}
