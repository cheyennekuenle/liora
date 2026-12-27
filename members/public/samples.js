// Invented people for the preview of the owner's list. Nobody here is real.
const DAY = 86400000, now = Date.now(), ago = (n) => now - n * DAY, ahead = (n) => now + n * DAY;
const row = (id, email, membership, extra = {}) => ({ id, email, status: "active", joinedAt: ago(40), signedInAt: ago(1), savedAt: ago(1), newKeysUntil: null, membership, ...extra });
export const members = [
  row("1", "ondine@liora.example", { state: "active", hasAccess: true, tier: "infinity", paidThrough: ahead(210), cancelAt: null }),
  row("2", "bram@liora.example", { state: "awaiting_approval", hasAccess: false, tier: "celestial", paidThrough: ahead(29), cancelAt: null }, { joinedAt: ago(1), savedAt: null }),
  row("3", "ilse@liora.example", null, { joinedAt: ago(6), savedAt: null }),
  row("4", "maren@liora.example", { state: "canceling", hasAccess: true, tier: "celestial", paidThrough: ahead(12), cancelAt: ahead(12) }, { status: "suspended", signedInAt: null })
];
export const purchases = [
  { subscriptionId: "s1", email: "bram@liora.example", tier: "celestial", interval: "month", paidThrough: ahead(29), state: "awaiting_approval", authorized: false, claimed: true },
  { subscriptionId: "s2", email: "ondine@liora.example", tier: "infinity", interval: "year", paidThrough: ahead(210), state: "active", authorized: true, claimed: true },
  { subscriptionId: "s3", email: "tessaly@liora.example", tier: "celestial", interval: "year", paidThrough: ahead(300), state: "refunded", authorized: true, claimed: false }
];
