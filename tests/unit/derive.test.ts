import { describe, expect, it } from 'vitest';
import { deriveView, locationProgress } from '../../src/core/derive';
import type { SEvent } from '../../src/core/types';
import { count, def, item, voidOf } from './helpers';

const D = def();
const view = (events: SEvent[], d = D) => deriveView(d, events);

describe('counting rules', () => {
  it('sums add events and treats nothing as uncounted', () => {
    const v = view([count({ wall: 1 }), count({ wall: 2 }), count({ wall: 3, qty: 3 })]);
    expect(v.bySku['S1']).toMatchObject({ counted: true, qty: 5, round: 1, firstCount: 5 });
    expect(v.bySku['S2']).toMatchObject({ counted: false, qty: 0, round: 0, firstCount: null });
  });
  it('a later set replaces the earlier total; adds after it continue from there', () => {
    const v = view([
      count({ wall: 1, qty: 4 }),
      count({ wall: 2, op: 'set', qty: 10 }),
      count({ wall: 3, qty: 2 }),
    ]);
    expect(v.bySku['S1']!.qty).toBe(12);
  });
  it('adds that happened before the set are superseded even when they arrive later', () => {
    const late = count({ wall: 1, qty: 99, dev: 'd2' });
    const v = view([count({ wall: 5, op: 'set', qty: 10 }), late]);
    expect(v.bySku['S1']!.qty).toBe(10);
  });
  it('counts per location add up for the item', () => {
    const v = view([count({ wall: 1, loc: 'A', qty: 3 }), count({ wall: 2, loc: 'B', qty: 4 })]);
    expect(v.bySku['S1']).toMatchObject({ qty: 7, byLocation: { A: 3, B: 4 } });
  });
  it('never goes below zero', () => {
    expect(view([count({ wall: 1, qty: -5 })]).bySku['S1']!.qty).toBe(0);
  });
  it('a recount replaces the first count and keeps it for comparison', () => {
    const v = view([
      count({ wall: 1, qty: 9 }),
      count({ wall: 2, round: 2, loc: '*', op: 'set', qty: 6 }),
    ]);
    expect(v.bySku['S1']).toMatchObject({ qty: 6, round: 2, firstCount: 9 });
  });
  it('undone events are ignored; a counted-then-undone item is uncounted again', () => {
    const a = count({ wall: 1 });
    const v = view([a, voidOf(a, 2)]);
    expect(v.bySku['S1']!.counted).toBe(false);
    expect(v.voidedCount).toBe(1);
  });
  it('ignores events of other sessions and reports orphans', () => {
    const other = { ...count({ wall: 1 }), sid: 'other-session' };
    const orphan = count({ wall: 2, sku: 'NOPE' });
    const v = view([other, orphan]);
    expect(v.bySku['S1']!.counted).toBe(false);
    expect(v.orphans).toEqual(['NOPE']);
  });
});

describe('items and barcodes added during the count', () => {
  const newItem: SEvent = {
    t: 'item',
    id: 'd1-5-0',
    sid: 'sess-0001',
    dev: 'd1',
    wall: 5,
    logical: 0,
    by: 'x',
    item: item('N1', { barcode: '4006381333931', expectedQty: 0 }),
  };
  it('adds new items flagged as new, with their barcode indexed', () => {
    const v = view([newItem, count({ wall: 6, sku: 'N1' })]);
    expect(v.bySku['N1']).toMatchObject({ isNew: true, qty: 1 });
    expect(v.barcodes['4006381333931']).toBe('N1');
  });
  it('link events map a barcode to an existing item, later link wins', () => {
    const link = (wall: number, sku: string): SEvent => ({
      t: 'link',
      id: `d1-${wall}-0`,
      sid: 'sess-0001',
      dev: 'd1',
      wall,
      logical: 0,
      by: 'x',
      barcode: '0036000291452',
      sku,
    });
    expect(view([link(1, 'S1')]).barcodes['0036000291452']).toBe('S1');
    expect(view([link(1, 'S1'), link(2, 'S2')]).barcodes['0036000291452']).toBe('S2');
    expect(view([link(2, 'S2'), link(1, 'S1')]).barcodes['0036000291452']).toBe('S2');
  });
  it('the first book item keeps a duplicated barcode', () => {
    const d = def([
      item('S1', { barcode: '4006381333931' }),
      item('S2', { barcode: '4006381333931' }),
    ]);
    expect(deriveView(d, []).barcodes['4006381333931']).toBe('S1');
  });
});

describe('conflicts', () => {
  it('two devices setting different totals for one slot is a set conflict, last write wins until resolved', () => {
    const v = view([
      count({ wall: 1, dev: 'd1', op: 'set', qty: 8 }),
      count({ wall: 2, dev: 'd2', op: 'set', qty: 12 }),
    ]);
    expect(v.conflicts).toHaveLength(1);
    expect(v.conflicts[0]).toMatchObject({ sku: 'S1', loc: 'A', kind: 'set', effective: 12 });
    expect(v.conflicts[0]!.candidates.map((c) => c.dev)).toEqual(['d1', 'd2']);
    expect(v.bySku['S1']!.qty).toBe(12);
  });
  it('two devices agreeing is not a conflict', () => {
    const v = view([
      count({ wall: 1, dev: 'd1', op: 'set', qty: 8 }),
      count({ wall: 2, dev: 'd2', op: 'set', qty: 8 }),
    ]);
    expect(v.conflicts).toEqual([]);
  });
  it('two devices adding to one slot is an overlap (possible double count)', () => {
    const v = view([count({ wall: 1, dev: 'd1', qty: 3 }), count({ wall: 2, dev: 'd2', qty: 3 })]);
    expect(v.conflicts[0]).toMatchObject({ kind: 'overlap', effective: 6 });
  });
  it('one device correcting itself is not a conflict', () => {
    expect(
      view([count({ wall: 1, op: 'set', qty: 8 }), count({ wall: 2, op: 'set', qty: 9 })])
        .conflicts,
    ).toEqual([]);
  });
  it('different devices on different locations do not conflict', () => {
    const v = view([
      count({ wall: 1, dev: 'd1', loc: 'A' }),
      count({ wall: 2, dev: 'd2', loc: 'B' }),
    ]);
    expect(v.conflicts).toEqual([]);
  });
  it('a resolution closes the conflict and wins over everything before it', () => {
    const events = [
      count({ wall: 1, dev: 'd1', op: 'set', qty: 8 }),
      count({ wall: 2, dev: 'd2', op: 'set', qty: 12 }),
      count({ wall: 3, dev: 'lead', op: 'set', qty: 10, resolved: true }),
    ];
    const v = view(events);
    expect(v.conflicts).toEqual([]);
    expect(v.bySku['S1']!.qty).toBe(10);
  });
  it('a count that arrives after the resolution re-opens the review', () => {
    const v = view([
      count({ wall: 3, dev: 'lead', op: 'set', qty: 10, resolved: true }),
      count({ wall: 4, dev: 'd2', qty: 1 }),
    ]);
    expect(v.conflicts).toHaveLength(1);
    expect(v.bySku['S1']!.qty).toBe(11);
  });
  it('undoing one side removes the conflict', () => {
    const b = count({ wall: 2, dev: 'd2', op: 'set', qty: 12 });
    const v = view([count({ wall: 1, dev: 'd1', op: 'set', qty: 8 }), b, voidOf(b, 3, 'd2')]);
    expect(v.conflicts).toEqual([]);
    expect(v.bySku['S1']!.qty).toBe(8);
  });
});

describe('progress and contributors', () => {
  it('reports progress per home location', () => {
    const d = def([
      item('S1', { location: 'A' }),
      item('S2', { location: 'A' }),
      item('S3', { location: 'B' }),
    ]);
    const v = deriveView(d, [
      count({ wall: 1, sku: 'S1' }),
      count({ wall: 2, sku: 'S3', loc: 'A' }),
    ]);
    expect(locationProgress(v)).toEqual([
      { location: 'A', total: 2, counted: 1 },
      { location: 'B', total: 1, counted: 1 },
    ]);
  });
  it('lists contributors with event counts', () => {
    const v = view([
      count({ wall: 1, dev: 'd1' }),
      count({ wall: 2, dev: 'd2', by: 'Amina' }),
      count({ wall: 3, dev: 'd2', by: 'Amina' }),
    ]);
    expect(v.contributors).toEqual([
      { dev: 'd1', by: 'd1', events: 1, lastWall: 1 },
      { dev: 'd2', by: 'Amina', events: 2, lastWall: 3 },
    ]);
  });
});
