/**
 * Turns the text of a scanned receipt into bill items and charges.
 *
 * Pure TypeScript (no React, no network) so it is unit-tested in
 * receiptParser.test.ts, like split.ts.
 *
 * How it works, in the order a person would read a receipt:
 *   1. Every line ending in a price (12.50, RM12.50, 1,234.50) is looked at.
 *   2. Keywords decide what the line is: service charge, SST, rounding,
 *      discount, total, or a payment line (cash, card, DuitNow) to skip.
 *   3. Anything else before the total is a food or drink item.
 *   4. The check that matters: are SST and service charge ALREADY inside
 *      the item prices? Many Malaysian receipts print "SST 6% (incl.)"
 *      just for information. Keywords alone aren't trusted for this; we
 *      test which version adds up to the printed total.
 *
 * OCR is never perfect, so the result always goes to a review screen
 * where people can fix names and prices before anything is saved.
 *
 * Money is handled in sen (whole numbers) inside this file, because
 * 0.1 + 0.2 !== 0.3 in JavaScript, and converted to ringgit at the end.
 */

export type ScannedItem = {
  label: string;
  qty: number;
  /** Line total in RM, quantity already multiplied in. */
  amount: number;
};

export type ParsedReceipt = {
  items: ScannedItem[];
  /** Amounts in RM as printed on the receipt; 0 if not printed. */
  serviceCharge: number;
  sst: number;
  rounding: number;
  /** Negative, e.g. -2.00 */
  discount: number;
  total: number | null;
  /** true = item prices already include SST / service charge. */
  pricesIncludeCharges: boolean;
  /** Things to double-check before saving, shown on the review screen. */
  warnings: string[];
};

/** Our sum may differ from the printed total by this much (sen). */
const TOLERANCE_SEN = 5;

// A price at the end of a line: 12.50  1,234.50  -2.00  RM12.50  (0.01)
const AMOUNT_AT_END =
  /\(?(-?\s?(?:RM)?\s?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\)?\s*$/i;

const IS = {
  subtotal: /sub\s*-?\s*total/i,
  // "Total" at the START of a line. Checked before SST so that
  // "TOTAL (INCL. SST) 40.10" counts as the total, not as tax.
  totalFirst: /^\s*(grand\s*total|nett?\s*total|total|amount\s*due|jumlah)\b/i,
  // A total we trust over a plain "Total" printed above rounding
  strongTotal: /grand\s*total|nett?\s*total|amount\s*due|total\s*(due|payable)/i,
  service: /service\s*(charge|chg|chrg)|\bsvc\b|\bs\/c\b|caj\s*perkhidmatan/i,
  sst: /\b(sst|service\s*tax|sales\s*tax|gst|tax|cukai)\b/i,
  rounding: /round(ing)?/i,
  discount: /\b(disc(ount)?|promo|voucher)\b/i,
  total: /\btotal\b/i,
  // Payment lines: never food
  payment:
    /\b(cash|change|tender(ed)?|visa|master(card)?|amex|debit|credit|card|paid|payment|balance|duitnow|tng|touch\s*'?n\s*go|grab\s*pay|boost|e-?wallet|bayar|baki)\b/i,
};

const INCLUSIVE_WORDS = /\b(incl(usive|\.)?|included|termasuk)\b/i;

function toSen(raw: string): number | null {
  const negative = /^\(.*\)$/.test(raw.trim()) || raw.includes('-');
  const cleaned = raw.replace(/[()\s,-]/g, '').replace(/^RM/i, '');
  if (!/^\d+\.\d{2}$/.test(cleaned)) return null;
  const sen = Math.round(parseFloat(cleaned) * 100);
  return negative ? -sen : sen;
}

const toRM = (sen: number) => Math.round(sen) / 100;

export function parseReceipt(rawText: string): ParsedReceipt {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/\t+/g, '  ')
        // OCR sometimes reads 7.00 as "7,00"
        .replace(/(\d),(\d{2})\s*$/, '$1.$2')
        .trim()
    )
    .filter(Boolean);

  const items: { label: string; qty: number; sen: number }[] = [];
  let service = 0;
  let sst = 0;
  let rounding = 0;
  let discount = 0;
  let total: number | null = null;
  let totalIsStrong = false;
  let pastTotal = false;
  let inclusiveHint = false;

  for (const line of lines) {
    if (INCLUSIVE_WORDS.test(line) && (IS.sst.test(line) || IS.service.test(line) || /price/i.test(line))) {
      inclusiveHint = true;
    }

    const match = line.match(AMOUNT_AT_END);
    if (!match || match.index === undefined) continue; // shop name, address, date…

    const sen = toSen(match[1]);
    if (sen === null) continue;
    // Lines like "(0.01)" are negative; AMOUNT_AT_END keeps the bracket outside
    const amount = /\(\s*[\d.,RM\s-]+\)\s*$/i.test(line) ? -Math.abs(sen) : sen;
    const label = line.slice(0, match.index).trim();

    if (IS.subtotal.test(label)) continue; // we add up the items ourselves
    if (IS.payment.test(label)) continue;

    if (IS.totalFirst.test(label)) {
      const strong = IS.strongTotal.test(label);
      if (total === null || (strong && !totalIsStrong)) {
        total = amount;
        totalIsStrong = strong;
      }
      pastTotal = true;
      continue;
    }
    if (IS.service.test(label)) { service += amount; continue; }
    if (IS.sst.test(label)) { sst += amount; continue; }
    if (IS.rounding.test(label)) { rounding += amount; continue; }
    if (IS.discount.test(label)) { discount += -Math.abs(amount); continue; }
    if (IS.total.test(label)) {
      if (total === null) total = amount;
      pastTotal = true;
      continue;
    }
    if (pastTotal) continue; // below the total is payment info, not food

    const item = toItem(label, amount);
    if (item) items.push(item);
  }

  // ----------------------------------------- are charges inside the prices?
  const itemsSen = items.reduce((s, i) => s + i.sen, 0);
  const charges = service + sst;
  const warnings: string[] = [];
  let pricesIncludeCharges: boolean;

  if (total !== null) {
    const fitsExclusive = Math.abs(itemsSen + discount + charges + rounding - total) <= TOLERANCE_SEN;
    const fitsInclusive = Math.abs(itemsSen + discount + rounding - total) <= TOLERANCE_SEN;

    if (charges !== 0 && fitsExclusive && !fitsInclusive) {
      pricesIncludeCharges = false;
    } else if (fitsInclusive) {
      pricesIncludeCharges = true;
    } else {
      pricesIncludeCharges = inclusiveHint;
      warnings.push(
        "The items don't add up to the receipt total. Check for a missing or misread item."
      );
    }
  } else {
    pricesIncludeCharges = inclusiveHint || charges === 0;
    warnings.push("Couldn't find the total, so double-check the prices.");
  }

  if (items.length === 0) {
    warnings.push('No items found. Try again with the receipt flat and well lit.');
  }

  return {
    items: items.map((i) => ({ label: i.label, qty: i.qty, amount: toRM(i.sen) })),
    serviceCharge: toRM(service),
    sst: toRM(sst),
    rounding: toRM(rounding),
    discount: toRM(discount),
    total: total === null ? null : toRM(total),
    pricesIncludeCharges,
    warnings,
  };
}

// "2 x Teh Tarik", "2x Teh Tarik", "x2 Teh Tarik", "2 Teh Tarik"
const QTY_PREFIX = /^(?:x\s*(\d{1,2})|(\d{1,2})\s*[xX@*]|(\d{1,2})(?=\s+[A-Za-z]))\s*/;

function toItem(label: string, sen: number) {
  let name = label;
  let qty = 1;

  const q = name.match(QTY_PREFIX);
  if (q) {
    qty = parseInt(q[1] ?? q[2] ?? q[3], 10) || 1;
    name = name.slice(q[0].length);
  }

  // A unit price left in the middle: "Teh Tarik 3.50" when the line total was 7.00
  name = name.replace(/\s+(?:RM\s?)?\d+\.\d{2}\s*$/i, '').trim();

  // A quantity after the name: "Teh Tarik x2" or "Teh Tarik  2"
  const after = name.match(/\s+(?:[xX]\s*)?(\d{1,2})$/);
  if (after && after.index !== undefined && after.index > 1) {
    qty = parseInt(after[1], 10) || qty;
    name = name.slice(0, after.index).trim();
  }

  name = name.replace(/^[^A-Za-z0-9(]+/, '').trim(); // stray OCR symbols like "* " or "- "

  if (name.length < 2 || sen <= 0) return null;
  return { label: name, qty, sen };
}
