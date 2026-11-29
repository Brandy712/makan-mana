/**
 * Unit tests for the bill split.
 * Run with: npm test
 *
 * The brief asks for automated test generation and for testing in weeks
 * 11-12. These tests are your evidence. Each one checks a rule a human
 * would argue about at the table, which is the point.
 */

import { calculateSplit, pickWinner, round2 } from './split';

describe('round2', () => {
  it('rounds to two decimal places', () => {
    expect(round2(10.005)).toBe(10.01);
    expect(round2(3.3333)).toBe(3.33);
  });
});

describe('calculateSplit', () => {
  const members = ['a', 'b', 'c'];

  it('splits a shared item equally', () => {
    const result = calculateSplit({
      items: [{ id: '1', label: 'Satay', amount: 30, eaterIds: ['a', 'b', 'c'] }],
      memberIds: members,
      taxPct: 0,
      servicePct: 0,
      payerId: 'a',
    });
    expect(result.shares.map((s) => s.subtotal)).toEqual([10, 10, 10]);
  });

  it('charges an item only to the people who ate it', () => {
    const result = calculateSplit({
      items: [{ id: '1', label: 'Teh tarik', amount: 10, eaterIds: ['a'] }],
      memberIds: members,
      taxPct: 0,
      servicePct: 0,
      payerId: 'a',
    });
    expect(result.shares.find((s) => s.memberId === 'a')!.subtotal).toBe(10);
    expect(result.shares.find((s) => s.memberId === 'b')!.subtotal).toBe(0);
  });

  it('applies SST on top of service charge, not alongside it', () => {
    // RM100 food + 10% service = RM110, then 6% SST on RM110 = RM6.60
    const result = calculateSplit({
      items: [{ id: '1', label: 'Food', amount: 100, eaterIds: ['a'] }],
      memberIds: ['a'],
      taxPct: 6,
      servicePct: 10,
      payerId: 'a',
    });
    expect(result.service).toBe(10);
    expect(result.tax).toBe(6.6);
    expect(result.grandTotal).toBe(116.6);
  });

  it('never loses sen to rounding', () => {
    // RM10 split three ways is RM3.333... — the parts must still sum to RM10
    const result = calculateSplit({
      items: [{ id: '1', label: 'Roti', amount: 10, eaterIds: members }],
      memberIds: members,
      taxPct: 0,
      servicePct: 0,
      payerId: 'a',
    });
    const summed = round2(result.shares.reduce((a, s) => a + s.total, 0));
    expect(summed).toBe(result.grandTotal);
  });

  it('never loses sen to rounding with service and SST', () => {
    // RM100 three ways with charges = RM116.60, which doesn't divide evenly
    const result = calculateSplit({
      items: [{ id: '1', label: 'Steamboat', amount: 100, eaterIds: members }],
      memberIds: members,
      taxPct: 6,
      servicePct: 10,
      payerId: 'a',
    });
    const summed = round2(result.shares.reduce((a, s) => a + s.total, 0));
    expect(summed).toBe(116.6);
  });

  it('flags items nobody claimed instead of hiding them', () => {
    const result = calculateSplit({
      items: [{ id: '1', label: 'Mystery dish', amount: 20, eaterIds: [] }],
      memberIds: members,
      taxPct: 0,
      servicePct: 0,
      payerId: 'a',
    });
    expect(result.unassigned).toHaveLength(1);
    expect(result.grandTotal).toBe(0);
  });

  it('handles an empty bill without dividing by zero', () => {
    const result = calculateSplit({
      items: [],
      memberIds: members,
      taxPct: 6,
      servicePct: 10,
      payerId: null,
    });
    expect(result.grandTotal).toBe(0);
    expect(result.shares.every((s) => s.total === 0)).toBe(true);
  });
});

describe('calculateSplit with charges switched off', () => {
  const base = {
    items: [{ id: '1', label: 'Food', amount: 100, eaterIds: ['a'] }],
    memberIds: ['a'],
    taxPct: 6,
    servicePct: 10,
    payerId: null,
  };

  it('SST only (no service charge), charged on the food alone', () => {
    // RM100 + 6% = RM106, not RM116.60
    const result = calculateSplit({ ...base, addService: false });
    expect(result.service).toBe(0);
    expect(result.tax).toBe(6);
    expect(result.grandTotal).toBe(106);
  });

  it('service charge only (no SST)', () => {
    const result = calculateSplit({ ...base, addTax: false });
    expect(result.service).toBe(10);
    expect(result.tax).toBe(0);
    expect(result.grandTotal).toBe(110);
  });

  it('neither: everyone pays the menu price', () => {
    const result = calculateSplit({ ...base, addService: false, addTax: false });
    expect(result.grandTotal).toBe(100);
  });
});

describe('calculateSplit with a scanned receipt', () => {
  // The Mamak receipt from receiptParser.test.ts: items 34.40,
  // service 3.44, SST 2.27, rounding -0.01, total 40.10
  const items = [
    { id: '1', label: 'Teh Tarik ×2', amount: 7, eaterIds: ['a', 'b'] },
    { id: '2', label: 'Nasi Lemak Ayam', amount: 12.9, eaterIds: ['a'] },
    { id: '3', label: 'Roti Canai ×2', amount: 4, eaterIds: ['c'] },
    { id: '4', label: 'Mee Goreng Mamak', amount: 10.5, eaterIds: ['b'] },
  ];
  const receipt = {
    items,
    memberIds: ['a', 'b', 'c'],
    taxPct: 6,
    servicePct: 10,
    payerId: 'a',
    serviceAmount: 3.44,
    taxAmount: 2.27,
    rounding: -0.01,
  };

  it('uses the printed charges, so the total matches the receipt exactly', () => {
    const result = calculateSplit(receipt);
    expect(result.grandTotal).toBe(40.1);
    const sum = result.shares.reduce((a, s) => a + s.total, 0);
    expect(Math.round(sum * 100) / 100).toBe(40.1);
  });

  it('adds nothing on top when prices already include SST and service', () => {
    const result = calculateSplit({ ...receipt, pricesIncludeCharges: true, rounding: 0 });
    expect(result.service).toBe(0);
    expect(result.tax).toBe(0);
    expect(result.shares.find((s) => s.memberId === 'c')!.total).toBe(4);
    expect(result.grandTotal).toBe(34.4);
  });

  it('only shares out charges for items that have been claimed so far', () => {
    // Only the RM 4.00 roti is claimed: that's 4 / 34.40 of the bill,
    // so c should carry that fraction of the service charge, not all of it.
    const partial = items.map((i) => (i.id === '3' ? i : { ...i, eaterIds: [] }));
    const result = calculateSplit({ ...receipt, items: partial });
    const c = result.shares.find((s) => s.memberId === 'c')!;
    expect(c.service).toBe(0.4); // 3.44 × 4 / 34.40
    expect(result.unassigned).toHaveLength(3);
  });
});

describe('pickWinner', () => {
  it('marks a place everyone liked as unanimous', () => {
    const winner = pickWinner(
      [
        { candidateId: 'x', userId: 'a', liked: true },
        { candidateId: 'x', userId: 'b', liked: true },
      ],
      2
    );
    expect(winner).toEqual({ candidateId: 'x', likes: 2, unanimous: true });
  });

  it('falls back to the most-liked place when nobody agrees fully', () => {
    const winner = pickWinner(
      [
        { candidateId: 'x', userId: 'a', liked: true },
        { candidateId: 'y', userId: 'b', liked: true },
        { candidateId: 'y', userId: 'c', liked: true },
      ],
      3
    );
    expect(winner!.candidateId).toBe('y');
    expect(winner!.unanimous).toBe(false);
  });

  it('returns null when every place was rejected', () => {
    expect(
      pickWinner([{ candidateId: 'x', userId: 'a', liked: false }], 1)
    ).toBeNull();
  });
});
