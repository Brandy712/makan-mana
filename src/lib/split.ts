/**
 * Bill splitting maths.
 *
 * This file is pure TypeScript — no React, no network, no database.
 * That is deliberate: it makes the logic unit-testable (see split.test.ts)
 * and it is the part of the codebase most worth being able to explain
 * line by line in your live demo.
 *
 * How the split works:
 *   1. Each item's amount is divided equally among the people who ate it.
 *   2. That gives every person a subtotal.
 *   3. Service charge, then SST, are applied in proportion to each
 *      person's subtotal. (Order matters in Malaysia: SST is charged on
 *      the amount AFTER service charge.)
 *   4. Totals are rounded to 2 decimal places. Rounding creates drift of
 *      a few sen, so any leftover is given to the payer rather than
 *      silently lost.
 *
 * Scanned receipts (added for the receipt-scanning feature):
 *   - If the prices ALREADY include SST and service charge, step 3 is
 *     skipped. Nobody pays more than the price they see.
 *   - If the receipt printed the charge amounts, those exact amounts are
 *     shared out instead of recalculating from the percentages, so our
 *     total always matches the receipt even when a restaurant rounds
 *     differently or doesn't charge SST on the service charge.
 *   - Printed amounts are for the WHOLE bill, so while some items are
 *     still unclaimed only the claimed share of them is handed out.
 *     Otherwise the first people to tap would carry everyone's SST.
 */

export type BillItem = {
  id: string;
  label: string;
  amount: number;
  eaterIds: string[];
};

export type SplitInput = {
  items: BillItem[];
  memberIds: string[];
  taxPct: number;      // SST, e.g. 6
  servicePct: number;  // service charge, e.g. 10
  payerId: string | null;
  /**
   * Each charge can be switched off: many kopitiams and mamaks add no
   * service charge, and some include SST in the menu price.
   * Both default to on, so older callers behave as before.
   */
  addService?: boolean;
  addTax?: boolean;
  /** Same as switching both off. Kept for older callers. */
  pricesIncludeCharges?: boolean;
  /** From a scanned receipt. */
  serviceAmount?: number | null; // printed on the receipt; overrides servicePct
  taxAmount?: number | null;     // printed on the receipt; overrides taxPct
  rounding?: number;             // e.g. -0.01
};

export type MemberShare = {
  memberId: string;
  subtotal: number;
  service: number;
  tax: number;
  rounding: number;
  total: number;
};

export type SplitResult = {
  shares: MemberShare[];
  subtotal: number;
  service: number;
  tax: number;
  rounding: number;
  grandTotal: number;
  unassigned: BillItem[];  // items nobody claimed — surfaced as a warning
};

/** Rounds to 2 dp without the floating-point surprises of toFixed(). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateSplit(input: SplitInput): SplitResult {
  const { items, memberIds, taxPct, servicePct, payerId } = input;

  // Step 1 & 2 — subtotal per person.
  const subtotals = new Map<string, number>();
  for (const id of memberIds) subtotals.set(id, 0);

  const unassigned: BillItem[] = [];

  for (const item of items) {
    const eaters = item.eaterIds.filter((id) => subtotals.has(id));
    if (eaters.length === 0) {
      unassigned.push(item);
      continue;
    }
    const perHead = item.amount / eaters.length;
    for (const id of eaters) {
      subtotals.set(id, (subtotals.get(id) ?? 0) + perHead);
    }
  }

  const subtotal = [...subtotals.values()].reduce((a, b) => a + b, 0);

  // Step 3 — charges, proportional to each person's share of the bill.
  // `claimed` is the share of the bill that people have tapped so far
  // (1 once every item is claimed), used to scale receipt amounts.
  const itemsTotal = items.reduce((a, i) => a + i.amount, 0);
  const claimed = itemsTotal === 0 ? 0 : subtotal / itemsTotal;

  const addService = (input.addService ?? true) && !input.pricesIncludeCharges;
  const addTax = (input.addTax ?? true) && !input.pricesIncludeCharges;

  // SST is charged on the food AND the service charge, so with service
  // switched off it's simply charged on the food.
  const serviceTotal = !addService
    ? 0
    : input.serviceAmount != null
      ? input.serviceAmount * claimed
      : subtotal * (servicePct / 100);
  const taxTotal = !addTax
    ? 0
    : input.taxAmount != null
      ? input.taxAmount * claimed
      : (subtotal + serviceTotal) * (taxPct / 100);
  const roundingTotal = (input.rounding ?? 0) * claimed;

  const shares: MemberShare[] = memberIds.map((memberId) => {
    const sub = subtotals.get(memberId) ?? 0;
    const ratio = subtotal === 0 ? 0 : sub / subtotal;
    const service = serviceTotal * ratio;
    const tax = taxTotal * ratio;
    const rounding = roundingTotal * ratio;
    return {
      memberId,
      subtotal: round2(sub),
      service: round2(service),
      tax: round2(tax),
      rounding: round2(rounding),
      total: round2(sub + service + tax + rounding),
    };
  });

  // Step 4 — absorb rounding drift so the parts always equal the whole.
  const grandTotal = round2(subtotal + serviceTotal + taxTotal + roundingTotal);
  const summed = round2(shares.reduce((a, s) => a + s.total, 0));
  const drift = round2(grandTotal - summed);

  if (drift !== 0 && shares.length > 0) {
    const target =
      shares.find((s) => s.memberId === payerId) ??
      [...shares].sort((a, b) => b.total - a.total)[0];
    target.total = round2(target.total + drift);
  }

  return {
    shares,
    subtotal: round2(subtotal),
    service: round2(serviceTotal),
    tax: round2(taxTotal),
    rounding: round2(roundingTotal),
    grandTotal,
    unassigned,
  };
}

/**
 * Picks the winning restaurant.
 * A "match" is a place everyone in the room liked. If there is no match,
 * fall back to the place with the most likes — otherwise a big group
 * can vote forever without ever agreeing.
 */
export function pickWinner(
  votes: { candidateId: string; userId: string; liked: boolean }[],
  memberCount: number
): { candidateId: string; likes: number; unanimous: boolean } | null {
  const likes = new Map<string, Set<string>>();

  for (const v of votes) {
    if (!v.liked) continue;
    if (!likes.has(v.candidateId)) likes.set(v.candidateId, new Set());
    likes.get(v.candidateId)!.add(v.userId);
  }
  if (likes.size === 0) return null;

  let best = { candidateId: '', likes: -1 };
  for (const [candidateId, voters] of likes) {
    if (voters.size > best.likes) best = { candidateId, likes: voters.size };
  }

  return {
    candidateId: best.candidateId,
    likes: best.likes,
    unanimous: memberCount > 0 && best.likes >= memberCount,
  };
}
