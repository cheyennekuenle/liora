/**
 * The only place that decides whether paid access exists.
 * Evaluated on every read, so access ends on time even if no event arrives.
 */

/** @returns {{state: string, hasAccess: boolean}} */
export function evaluateMembership(row, now) {
  const closed = state => ({ state, hasAccess: false });

  if (row.blocks) return closed(row.blocks.includes("dispute") ? "disputed" : "refunded");
  if (row.tier === null) return closed("unrecognized_plan");
  if (["canceled", "unpaid", "incomplete_expired"].includes(row.status)) return closed("ended");
  if (row.paid_through === null) return closed("awaiting_payment");
  // No trial or pause rule has been approved, so neither grants access.
  if (row.status !== "active" && row.status !== "past_due") return closed("inactive");
  if (row.paid_through <= now) {
    if (row.status === "past_due") return closed("payment_failed");
    return closed(row.cancel_at !== null && row.cancel_at <= now ? "ended" : "renewal_pending");
  }
  if (row.authorized !== 1) return closed("awaiting_approval");
  return { state: row.cancel_at === null ? "active" : "canceling", hasAccess: true };
}

/** The account's best membership: one with access if any, else the newest. */
export async function findMembership(store, accountId, now) {
  const all = (await store.membershipsFor(accountId))
    .map(row => ({ row, ...evaluateMembership(row, now) }));
  const usable = all.filter(entry => entry.hasAccess);
  return usable.find(entry => entry.row.tier === "infinity") ?? usable[0] ?? all[0] ?? null;
}

/**
 * For future feature routes: the tier this account may use now, or null.
 * accountId must come from an authenticated session, never from the request.
 */
export async function currentTier(store, accountId, now) {
  const membership = await findMembership(store, accountId, now);
  return membership?.hasAccess ? membership.row.tier : null;
}
