import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { deriveView } from '../../src/core/derive';
import { bps, buildVariance } from '../../src/core/variance';
import { DEFAULT_THRESHOLDS } from '../../src/core/types';
import { count, def, item } from './helpers';

const T = DEFAULT_THRESHOLDS; // 5% or 1,000.00

function report(items: ReturnType<typeof item>[], counts: Record<string, number>, opts = {}) {
  const events = Object.entries(counts).map(([sku, qty], i) =>
    count({ wall: i + 1, sku, op: 'set', qty }),
  );
  return buildVariance(deriveView(def(items), events), T, opts);
}

describe('bps', () => {
  it('rounds to integer basis points, half away from zero', () => {
    expect(bps(1, 3)).toBe(3333);
    expect(bps(-1, 3)).toBe(-3333);
    expect(bps(2, 3)).toBe(6667);
    expect(bps(-5, 10)).toBe(-5000);
    expect(bps(0, 7)).toBe(0);
    expect(bps(5, 0)).toBeNull();
  });
});

describe('variance maths in integer cents', () => {
  it('computes qty, value and percentage per item', () => {
    const r = report([item('S1', { expectedQty: 40, unitCostCents: 1999 })], { S1: 37 });
    expect(r.rows[0]).toMatchObject({
      expectedQty: 40,
      countedQty: 37,
      varianceQty: -3,
      expectedValueCents: 79960,
      countedValueCents: 73963,
      varianceValueCents: -5997,
      varianceBps: -750,
    });
  });
  it('sorts by value at risk, shortages and overages alike, ties by units then SKU', () => {
    const r = report(
      [
        item('A', { expectedQty: 10, unitCostCents: 100 }),
        item('B', { expectedQty: 10, unitCostCents: 10_000 }),
        item('C', { expectedQty: 10, unitCostCents: 5_000 }),
        item('D', { expectedQty: 10, unitCostCents: 100 }),
      ],
      { A: 8, B: 9, C: 11, D: 8 },
    );
    expect(r.rows.map((x) => x.sku)).toEqual(['B', 'C', 'A', 'D']);
  });
  it('flags by percentage, by value, and unexpected stock; leaves small variances alone', () => {
    const r = report(
      [
        item('P', { expectedQty: 100, unitCostCents: 10 }), // -6% , tiny value
        item('V', { expectedQty: 1000, unitCostCents: 50_000 }), // -1% but 5,000.00 value
        item('N', { expectedQty: 0, unitCostCents: 10 }), // unexpected stock
        item('OK', { expectedQty: 100, unitCostCents: 10 }), // -1%
        item('Z', { expectedQty: 100, unitCostCents: 10 }), // exact match
      ],
      { P: 94, V: 990, N: 2, OK: 99, Z: 100 },
    );
    const by = Object.fromEntries(r.rows.map((x) => [x.sku, x]));
    expect(by['P']!.reasons).toEqual(['percentage']);
    expect(by['V']!.reasons).toEqual(['value']);
    expect(by['N']!.reasons).toEqual(['unexpected stock']);
    expect(by['OK']!.flagged).toBe(false);
    expect(by['Z']!.flagged).toBe(false);
    expect(r.summary.flagged).toBe(3);
    expect(by['N']!.varianceBps).toBeNull();
  });
  it('items with no cost are flagged by percentage only and carry zero value', () => {
    const r = report([item('X', { expectedQty: 10, unitCostCents: null })], { X: 5 });
    expect(r.rows[0]).toMatchObject({
      varianceValueCents: 0,
      flagged: true,
      reasons: ['percentage'],
    });
    expect(r.summary.itemsWithoutCost).toBe(1);
  });
  it('summarises shrinkage and overage separately', () => {
    const r = report(
      [
        item('A', { expectedQty: 10, unitCostCents: 1000 }),
        item('B', { expectedQty: 10, unitCostCents: 500 }),
        item('C', { expectedQty: 5, unitCostCents: 200 }),
      ],
      { A: 7, B: 11, C: 5 },
    );
    expect(r.summary).toMatchObject({
      itemsTotal: 3,
      itemsIncluded: 3,
      matched: 1,
      short: 1,
      over: 1,
      expectedValueCents: 10000 + 5000 + 1000,
      countedValueCents: 7000 + 5500 + 1000,
      netVarianceCents: -2500,
      shrinkCents: 3000,
      overageCents: 500,
      shrinkBps: 1875,
      unitsShort: 3,
      unitsOver: 1,
    });
  });
  it('keeps uncounted items out of the totals unless told to treat them as zero', () => {
    const items = [
      item('A', { expectedQty: 10, unitCostCents: 100 }),
      item('B', { expectedQty: 10, unitCostCents: 100 }),
    ];
    const off = report(items, { A: 10 });
    expect(off.summary).toMatchObject({ itemsUncounted: 1, itemsIncluded: 1, shrinkCents: 0 });
    expect(off.rows.find((r) => r.sku === 'B')).toMatchObject({
      counted: false,
      varianceQty: 0,
      flagged: false,
    });
    const on = report(items, { A: 10 }, { uncountedAsZero: true });
    expect(on.summary).toMatchObject({
      itemsUncounted: 0,
      itemsIncluded: 2,
      shrinkCents: 1000,
      short: 1,
    });
  });
  it('shows the first count when a recount replaced it', () => {
    const d = def([item('A', { expectedQty: 10 })]);
    const v = deriveView(d, [
      count({ wall: 1, sku: 'A', op: 'set', qty: 4 }),
      count({ wall: 2, sku: 'A', round: 2, loc: '*', op: 'set', qty: 9 }),
    ]);
    const row = buildVariance(v, T).rows[0]!;
    expect(row).toMatchObject({ countedQty: 9, firstCount: 4, round: 2, varianceQty: -1 });
  });
  it('groups shrinkage by home location', () => {
    const r = report(
      [
        item('A', { location: 'L1', expectedQty: 10, unitCostCents: 100 }),
        item('B', { location: 'L2', expectedQty: 10, unitCostCents: 100 }),
      ],
      { A: 5, B: 9 },
    );
    expect(r.byLocation.map((l) => [l.location, l.shrinkCents])).toEqual([
      ['L1', 500],
      ['L2', 100],
    ]);
  });
  it('property: every number is an integer and net = counted - expected for counted items', () => {
    const row = fc.record({
      expectedQty: fc.integer({ min: 0, max: 5000 }),
      unitCostCents: fc.option(fc.integer({ min: 0, max: 5_000_000 }), { nil: null }),
      counted: fc.option(fc.integer({ min: 0, max: 5000 }), { nil: undefined }),
    });
    fc.assert(
      fc.property(fc.array(row, { minLength: 1, maxLength: 30 }), fc.boolean(), (rows, zero) => {
        const items = rows.map((r, i) =>
          item(`K${i}`, { expectedQty: r.expectedQty, unitCostCents: r.unitCostCents }),
        );
        const counts: Record<string, number> = {};
        rows.forEach((r, i) => {
          if (r.counted !== undefined) counts[`K${i}`] = r.counted;
        });
        const rep = report(items, counts, { uncountedAsZero: zero });
        for (const r of rep.rows) {
          for (const n of [
            r.varianceQty,
            r.varianceValueCents,
            r.expectedValueCents,
            r.countedValueCents,
          ])
            expect(Number.isInteger(n)).toBe(true);
          if (r.varianceBps !== null) expect(Number.isInteger(r.varianceBps)).toBe(true);
        }
        const s = rep.summary;
        expect(s.netVarianceCents).toBe(s.countedValueCents - s.expectedValueCents);
        expect(s.netVarianceCents).toBe(s.overageCents - s.shrinkCents);
        expect(s.matched + s.short + s.over).toBe(s.itemsIncluded);
        expect(s.itemsIncluded + s.itemsUncounted).toBe(s.itemsTotal);
        const sorted = rep.rows.map((r) => Math.abs(r.varianceValueCents));
        expect(sorted).toEqual([...sorted].sort((a, b) => b - a));
      }),
    );
  });
});

describe('recount queue', () => {
  it('ranks by the first count so recounted items stay in the queue', async () => {
    const { recountQueue } = await import('../../src/core/recount');
    const d = def([
      item('A', { expectedQty: 10, unitCostCents: 1000 }),
      item('B', { expectedQty: 10, unitCostCents: 100 }),
      item('C', { expectedQty: 10 }),
    ]);
    const events = [
      count({ wall: 1, sku: 'A', op: 'set', qty: 2 }),
      count({ wall: 2, sku: 'B', op: 'set', qty: 5 }),
      count({ wall: 3, sku: 'C', op: 'set', qty: 10 }),
      count({ wall: 4, sku: 'A', round: 2, loc: '*', op: 'set', qty: 10 }), // recount found the stock
    ];
    const v = deriveView(d, events);
    expect(buildVariance(v, T).rows.find((r) => r.sku === 'A')!.flagged).toBe(false);
    expect(recountQueue(v, T, 10).map((r) => r.sku)).toEqual(['A', 'B']);
    expect(recountQueue(v, T, 1).map((r) => r.sku)).toEqual(['A']);
  });
});
