/**
 * Tests for reading receipts. The sample receipts below are typed out the
 * way OCR.space returns them (one receipt line per text line).
 * Expected values were worked out by hand from the receipts.
 */

import { parseReceipt } from './receiptParser';

const MAMAK = `
RESTORAN NASI KANDAR PELITA
No. 12, Jalan SS15/4, Subang Jaya
Date: 22/11/2026  Table 7
2 x Teh Tarik\t3.50\t7.00
Nasi Lemak Ayam\t12.90
Roti Canai x2\t4.00
Mee Goreng Mamak\t10.50
Subtotal\t34.40
Service Charge 10%\t3.44
SST 6%\t2.27
Rounding Adj\t-0.01
TOTAL\t40.10
Cash\t50.00
Change\t9.90
Thank you, come again!
`;

const KOPITIAM = `
KOPITIAM UNCLE LIM
Kopi O Ais          2.80
Char Kuey Teow      9.50
Chicken Rice        8.90
TOTAL (INCL. SST)  21.20
SST 6% Included     1.20
DuitNow QR         21.20
`;

describe('parseReceipt', () => {
  it('reads items and quantities', () => {
    const r = parseReceipt(MAMAK);
    expect(r.items).toEqual([
      { label: 'Teh Tarik', qty: 2, amount: 7 },
      { label: 'Nasi Lemak Ayam', qty: 1, amount: 12.9 },
      { label: 'Roti Canai', qty: 2, amount: 4 },
      { label: 'Mee Goreng Mamak', qty: 1, amount: 10.5 },
    ]);
  });

  it('reads the printed charges and total', () => {
    const r = parseReceipt(MAMAK);
    expect(r.serviceCharge).toBe(3.44);
    expect(r.sst).toBe(2.27);
    expect(r.rounding).toBe(-0.01);
    expect(r.total).toBe(40.1);
  });

  it('knows charges are ON TOP when items + charges = total', () => {
    const r = parseReceipt(MAMAK);
    expect(r.pricesIncludeCharges).toBe(false);
    expect(r.warnings).toEqual([]);
  });

  it('knows SST is ALREADY INCLUDED when items alone = total', () => {
    const r = parseReceipt(KOPITIAM);
    expect(r.items).toHaveLength(3);
    expect(r.total).toBe(21.2); // "TOTAL (INCL. SST)" is the total, not tax
    expect(r.sst).toBe(1.2);
    expect(r.pricesIncludeCharges).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it('works it out from the maths even with no "incl." wording', () => {
    const r = parseReceipt('Burger 15.00\nFries 6.00\nService Charge 2.10\nTOTAL 21.00');
    expect(r.pricesIncludeCharges).toBe(true);
  });

  it('skips payment lines printed after the total', () => {
    const r = parseReceipt(MAMAK);
    expect(r.items.map((i) => i.label)).not.toContain('Cash');
    expect(r.items.map((i) => i.label)).not.toContain('Change');
  });

  it('prefers Grand Total over a Total printed before rounding', () => {
    const r = parseReceipt('Nasi Goreng 10.03\nTotal 10.03\nRounding -0.03\nGrand Total 10.00');
    expect(r.total).toBe(10);
    expect(r.warnings).toEqual([]);
  });

  it('handles commas read instead of decimal points, and RM prefixes', () => {
    const r = parseReceipt('Milo Ais RM4,50\nTOTAL RM4.50');
    expect(r.items).toEqual([{ label: 'Milo Ais', qty: 1, amount: 4.5 }]);
  });

  it('applies a discount line', () => {
    const r = parseReceipt('Pizza 30.00\nMember Disc -3.00\nTOTAL 27.00');
    expect(r.discount).toBe(-3);
    expect(r.items).toHaveLength(1);
    expect(r.warnings).toEqual([]);
  });

  it('warns when the items do not add up (OCR missed a line)', () => {
    const r = parseReceipt('Burger 15.00\nSST 6% 0.90\nTOTAL 22.26');
    expect(r.warnings).toHaveLength(1);
  });

  it('warns when nothing is readable', () => {
    const r = parseReceipt('blurry\nphoto');
    expect(r.items).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});
