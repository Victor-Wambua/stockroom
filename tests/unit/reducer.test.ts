import { describe, expect, it } from 'vitest';
import { deriveView } from '../../src/core/derive';
import { importEvents, reduce, type Action, type EngineState } from '../../src/core/reducer';
import { lookup, scanTransition, searchItems, type ScanState } from '../../src/core/scan';
import { def, item } from './helpers';

const D = def([
  item('S1', { barcode: '4006381333931', name: 'Claw hammer 16oz' }),
  item('S2', { name: 'Claw hammer 20oz' }),
  item('S3', { barcode: '0036000291452', name: 'Wood screws 4x30mm' }),
]);
const fresh = (dev = 'dev1'): EngineState => ({ def: D, events: [], dev, by: 'Wanjiru' });
const run = (s: EngineState, a: Action, now = 1000) => reduce(s, a, now);
const add = (sku: string, qty = 1): Action => ({ type: 'count', sku, loc: 'A', op: 'add', qty });

describe('reduce: count', () => {
  it('emits one event, appends to the log and does not mutate the input', () => {
    const s = fresh();
    const out = run(s, add('S1'));
    expect(out.error).toBeUndefined();
    expect(out.emitted).toHaveLength(1);
    expect(out.state.events).toHaveLength(1);
    expect(s.events).toHaveLength(0);
    expect(out.emitted[0]).toMatchObject({
      t: 'count',
      sku: 'S1',
      loc: 'A',
      round: 1,
      op: 'add',
      qty: 1,
      dev: 'dev1',
      by: 'Wanjiru',
    });
  });
  it('gives strictly increasing clocks even when the wall clock stands still or goes backwards', () => {
    let s = fresh();
    const walls: number[][] = [];
    for (const now of [1000, 1000, 1000, 500, 2000]) {
      s = run(s, add('S1'), now).state;
      const e = s.events.at(-1)!;
      walls.push([e.wall, e.logical]);
    }
    expect(walls).toEqual([
      [1000, 0],
      [1000, 1],
      [1000, 2],
      [1000, 3],
      [2000, 0],
    ]);
    expect(new Set(s.events.map((e) => e.id)).size).toBe(5);
  });
  it.each([
    [{ ...add('NOPE') }, /Unknown item/],
    [{ ...add('S1', 1.5) }, /whole number/],
    [{ type: 'count', sku: 'S1', loc: 'A', op: 'set', qty: -1 } as Action, /between 0/],
    [{ type: 'count', sku: 'S1', loc: 'A', op: 'add', qty: 1e9 } as Action, /between 0/],
    [{ type: 'count', sku: 'S1', loc: '  ', op: 'add', qty: 1 } as Action, /location/],
    [{ type: 'count', sku: 'S1', loc: 'A', op: 'add', qty: 1, round: 0 } as Action, /round/],
  ])('rejects invalid input %#', (action, message) => {
    const out = run(fresh(), action);
    expect(out.error).toMatch(message);
    expect(out.emitted).toEqual([]);
    expect(out.state.events).toEqual([]);
  });
  it('recounts are stored against all locations', () => {
    const out = run(fresh(), { type: 'count', sku: 'S1', loc: 'A', op: 'set', qty: 4, round: 2 });
    expect(out.emitted[0]).toMatchObject({ loc: '*', round: 2 });
  });
});

describe('reduce: undo', () => {
  it("voids this device's most recent action, repeatedly, back to empty", () => {
    let s = fresh();
    s = run(s, add('S1')).state;
    s = run(s, add('S1')).state;
    s = run(s, add('S2')).state;
    const v = () => deriveView(D, s.events);
    expect(v().bySku['S1']!.qty).toBe(2);
    s = run(s, { type: 'undo' }).state;
    expect(v().bySku['S2']!.counted).toBe(false);
    s = run(s, { type: 'undo' }).state;
    s = run(s, { type: 'undo' }).state;
    expect(v().bySku['S1']!.counted).toBe(false);
    const out = run(s, { type: 'undo' });
    expect(out.error).toMatch(/Nothing to undo/);
  });
  it("never undoes another device's events", () => {
    const other = run(fresh('devB'), add('S1')).state;
    const mine = importEvents(fresh('dev1'), other.events).state;
    expect(run(mine, { type: 'undo' }).error).toMatch(/Nothing to undo/);
  });
});

describe('reduce: items, links, resolutions', () => {
  it('adds a new item with zero expected, rejecting duplicate SKUs case-insensitively', () => {
    const a = run(fresh(), {
      type: 'addItem',
      item: item('n-1', { name: ' Mystery bolt ', barcode: ' 12345 678 ', expectedQty: 99 }),
    });
    expect(a.error).toBeUndefined();
    const v = deriveView(D, a.state.events);
    expect(v.bySku['n-1']).toMatchObject({
      name: 'Mystery bolt',
      expectedQty: 0,
      isNew: true,
      barcode: '12345678',
    });
    expect(run(a.state, { type: 'addItem', item: item('N-1') }).error).toMatch(/already exists/);
    expect(run(fresh(), { type: 'addItem', item: item('', {}) }).error).toMatch(/SKU is required/);
    expect(run(fresh(), { type: 'addItem', item: item('Z', { name: ' ' }) }).error).toMatch(
      /Name is required/,
    );
  });
  it('links an unknown barcode to an existing item so the next scan finds it', () => {
    const s = run(fresh(), { type: 'link', barcode: '5901234123457', sku: 'S2' }).state;
    expect(lookup(deriveView(D, s.events), '5901234123457')).toEqual({
      kind: 'item',
      sku: 'S2',
      via: 'barcode',
    });
    expect(run(fresh(), { type: 'link', barcode: '5901234123457', sku: 'NOPE' }).error).toMatch(
      /Unknown item/,
    );
  });
  it('resolve writes an absolute, flagged count', () => {
    const out = run(fresh(), { type: 'resolve', sku: 'S1', loc: 'A', round: 1, qty: 7 });
    expect(out.emitted[0]).toMatchObject({ op: 'set', qty: 7, resolved: true });
  });
});

describe('importEvents', () => {
  it('merges new events, counts only the new ones, and is idempotent', () => {
    const b = run(run(fresh('devB'), add('S1')).state, add('S2')).state;
    const a = run(fresh('devA'), add('S1')).state;
    const first = importEvents(a, b.events);
    expect(first.added).toBe(2);
    expect(first.state.events).toHaveLength(3);
    const second = importEvents(first.state, b.events);
    expect(second.added).toBe(0);
    expect(second.state.events).toEqual(first.state.events);
  });
  it('ignores events from another session', () => {
    const b = run(fresh('devB'), add('S1')).state;
    const foreign = b.events.map((e) => ({ ...e, sid: 'other' }));
    expect(importEvents(fresh(), foreign).added).toBe(0);
  });
});

describe('lookup and search', () => {
  const v = deriveView(D, []);
  it('finds by barcode, by UPC-A / EAN-13 equivalence, and by SKU', () => {
    expect(lookup(v, '4006381333931')).toEqual({ kind: 'item', sku: 'S1', via: 'barcode' });
    expect(lookup(v, ' 4006381333931\n')).toMatchObject({ sku: 'S1' });
    expect(lookup(v, '036000291452')).toEqual({ kind: 'item', sku: 'S3', via: 'barcode' });
    expect(lookup(v, '0036000291452')).toMatchObject({ sku: 'S3' });
    expect(lookup(v, 's2')).toEqual({ kind: 'item', sku: 'S2', via: 'sku' });
  });
  it('reports unknown codes with whether the check digit is valid', () => {
    expect(lookup(v, '5901234123457')).toMatchObject({ kind: 'unknown', gtinValid: true });
    expect(lookup(v, '5901234123450')).toMatchObject({ kind: 'unknown', gtinValid: false });
    expect(lookup(v, '   ')).toEqual({ kind: 'empty' });
  });
  it('searches names and SKUs with the best match first', () => {
    expect(searchItems(v, 'hammer').map((i) => i.sku)).toEqual(['S1', 'S2']);
    expect(searchItems(v, 'hammer 20').map((i) => i.sku)).toEqual(['S2']);
    expect(searchItems(v, 's3')[0]!.sku).toBe('S3');
    expect(searchItems(v, 'zzz')).toEqual([]);
    expect(searchItems(v, '')).toEqual([]);
  });
});

describe('count screen state machine', () => {
  const idle: ScanState = { kind: 'idle' };
  it('walks scan -> keypad -> dismiss -> dismiss', () => {
    let s = scanTransition(idle, { type: 'found', sku: 'S1' });
    expect(s).toEqual({ kind: 'item', sku: 'S1' });
    s = scanTransition(s, { type: 'keypad', mode: 'set' });
    expect(s).toEqual({ kind: 'keypad', sku: 'S1', mode: 'set' });
    s = scanTransition(s, { type: 'dismiss' });
    expect(s).toEqual({ kind: 'item', sku: 'S1' });
    expect(scanTransition(s, { type: 'dismiss' })).toEqual(idle);
  });
  it('a new scan replaces an open keypad; the keypad cannot open without an item', () => {
    const keypad: ScanState = { kind: 'keypad', sku: 'S1', mode: 'add' };
    expect(scanTransition(keypad, { type: 'found', sku: 'S2' })).toEqual({
      kind: 'item',
      sku: 'S2',
    });
    expect(scanTransition(idle, { type: 'keypad', mode: 'set' })).toEqual(idle);
    expect(scanTransition({ kind: 'unknown', code: 'x' }, { type: 'keypad', mode: 'set' })).toEqual(
      { kind: 'unknown', code: 'x' },
    );
  });
  it('unknown codes open the unknown flow, and dismiss returns to idle', () => {
    const s = scanTransition({ kind: 'item', sku: 'S1' }, { type: 'unknown', code: '123' });
    expect(s).toEqual({ kind: 'unknown', code: '123' });
    expect(scanTransition(s, { type: 'dismiss' })).toEqual(idle);
  });
});
