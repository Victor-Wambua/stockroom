import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { deriveView } from '../../src/core/derive';
import { mergeEvents } from '../../src/core/merge';
import { importEvents, reduce, type Action, type EngineState } from '../../src/core/reducer';
import type { SEvent } from '../../src/core/types';
import { def, item } from './helpers';

const DEV = ['a', 'b', 'c'] as const;
const SKUS = ['S1', 'S2', 'S3'] as const;

const idOf = (dev: string, wall: number, logical: number) =>
  `${dev}-${wall.toString(36)}-${logical}`;

const base = fc.record({
  dev: fc.constantFrom(...DEV),
  wall: fc.integer({ min: 1, max: 12 }),
  logical: fc.integer({ min: 0, max: 2 }),
});

const countEvent: fc.Arbitrary<SEvent> = fc
  .tuple(
    base,
    fc.constantFrom(...SKUS),
    fc.constantFrom('A', 'B'),
    fc.constantFrom(1, 2),
    fc.constantFrom('add' as const, 'set' as const),
    fc.integer({ min: -3, max: 20 }),
    fc.boolean(),
  )
  .map(([b, sku, loc, round, op, qty, resolved]) => ({
    t: 'count' as const,
    id: idOf(b.dev, b.wall, b.logical),
    sid: 'sess-0001',
    ...b,
    by: b.dev,
    sku,
    loc: round === 2 ? '*' : loc,
    round,
    op,
    qty: op === 'set' ? Math.abs(qty) : qty,
    ...(resolved && op === 'set' && qty % 5 === 0 ? { resolved: true } : {}),
  }));

const voidEvent: fc.Arbitrary<SEvent> = fc.tuple(base, base).map(([b, target]) => ({
  t: 'void' as const,
  id: idOf(b.dev, b.wall, b.logical) + 'v',
  sid: 'sess-0001',
  ...b,
  by: b.dev,
  target: idOf(target.dev, target.wall, target.logical),
}));

const log = fc.array(
  fc.oneof({ weight: 6, arbitrary: countEvent }, { weight: 1, arbitrary: voidEvent }),
  { maxLength: 25 },
);

const D = def([item('S1'), item('S2'), item('S3')]);
const view = (events: SEvent[]) => JSON.parse(JSON.stringify(deriveView(D, events)));

describe('merge is a join-semilattice on event logs', () => {
  it('commutative', () => {
    fc.assert(
      fc.property(log, log, (a, b) => {
        expect(mergeEvents(a, b)).toEqual(mergeEvents(b, a));
      }),
    );
  });
  it('associative', () => {
    fc.assert(
      fc.property(log, log, log, (a, b, c) => {
        expect(mergeEvents(mergeEvents(a, b), c)).toEqual(mergeEvents(a, mergeEvents(b, c)));
      }),
    );
  });
  it('idempotent: merging a file twice changes nothing', () => {
    fc.assert(
      fc.property(log, log, (a, b) => {
        const once = mergeEvents(a, b);
        expect(mergeEvents(once, b)).toEqual(once);
        expect(mergeEvents(once, once)).toEqual(once);
        expect(mergeEvents(a, a)).toEqual(mergeEvents(a));
      }),
    );
  });
  it('grow-only: nothing is ever lost by merging', () => {
    fc.assert(
      fc.property(log, log, (a, b) => {
        const ids = new Set(mergeEvents(a, b).map((e) => e.id));
        for (const e of [...a, ...b]) expect(ids.has(e.id)).toBe(true);
      }),
    );
  });
  it('order of many imports does not matter', () => {
    fc.assert(
      fc.property(fc.array(log, { minLength: 2, maxLength: 5 }), fc.nat(), (logs, seed) => {
        const rotated = [
          ...logs.slice(seed % logs.length),
          ...logs.slice(0, seed % logs.length),
        ].reverse();
        expect(mergeEvents(...logs)).toEqual(mergeEvents(...rotated));
      }),
    );
  });
});

describe('the derived view converges', () => {
  it('view(merge(a, b)) equals view(merge(b, a)) and ignores duplicates', () => {
    fc.assert(
      fc.property(log, log, (a, b) => {
        expect(view([...a, ...b])).toEqual(view([...b, ...a]));
        expect(view([...a, ...b, ...a, ...b])).toEqual(view([...a, ...b]));
      }),
    );
  });
  it('splitting any log into overlapping halves and merging gives the original view', () => {
    fc.assert(
      fc.property(log, fc.array(fc.boolean(), { maxLength: 25 }), (all, mask) => {
        const left = all.filter((_, i) => mask[i] !== false);
        const right = all.filter((_, i) => mask[i] !== true);
        expect(view(mergeEvents(left, right))).toEqual(view(all));
      }),
    );
  });
});

describe('end to end: devices generate events with the real reducer, then exchange files', () => {
  const action = fc.oneof(
    fc.record({
      type: fc.constant('count' as const),
      sku: fc.constantFrom(...SKUS),
      loc: fc.constantFrom('A', 'B'),
      op: fc.constant('add' as const),
      qty: fc.constantFrom(1, 1, 1, -1, 5),
    }),
    fc.record({
      type: fc.constant('count' as const),
      sku: fc.constantFrom(...SKUS),
      loc: fc.constantFrom('A', 'B'),
      op: fc.constant('set' as const),
      qty: fc.integer({ min: 0, max: 30 }),
    }),
    fc.record({
      type: fc.constant('count' as const),
      sku: fc.constantFrom(...SKUS),
      loc: fc.constant('*'),
      op: fc.constant('set' as const),
      qty: fc.integer({ min: 0, max: 30 }),
      round: fc.constant(2),
    }),
    fc.constant({ type: 'undo' as const }),
  ) as fc.Arbitrary<Action>;
  const script = fc.array(fc.tuple(fc.integer({ min: 0, max: 2 }), action), { maxLength: 30 });

  it('two or three devices converge to the same counts regardless of exchange order', () => {
    fc.assert(
      fc.property(script, fc.integer({ min: 0, max: 5 }), (steps, perm) => {
        const devs: EngineState[] = ['a', 'b', 'c'].map((d) => ({
          def: D,
          events: [],
          dev: d,
          by: d,
        }));
        let now = 1000;
        for (const [who, act] of steps) {
          now += 7;
          devs[who] = reduce(devs[who]!, act, now).state;
        }
        const orders = [
          [0, 1, 2],
          [0, 2, 1],
          [1, 0, 2],
          [1, 2, 0],
          [2, 0, 1],
          [2, 1, 0],
        ];
        const order = orders[perm]!;
        // Lead imports the files in a permuted order, then every device imports the lead's file.
        let lead: EngineState = { def: D, events: [], dev: 'lead', by: 'lead' };
        for (const i of order) lead = importEvents(lead, devs[i]!.events).state;
        const leadView = view(lead.events);
        for (const d of devs) {
          const merged = importEvents(d, lead.events).state;
          expect(view(merged.events)).toEqual(leadView);
        }
        // Importing the same file again changes nothing.
        const again = importEvents(lead, devs[order[0]!]!.events);
        expect(again.added).toBe(0);
        expect(again.state.events).toEqual(lead.events);
      }),
      { numRuns: 150 },
    );
  });

  it('events written after an import always sort after everything imported, even with a slow clock', () => {
    fc.assert(
      fc.property(script, (steps) => {
        let remote: EngineState = { def: D, events: [], dev: 'remote', by: 'r' };
        let t = 1_000_000; // remote clock far ahead of the local one
        for (const [, act] of steps) remote = reduce(remote, act, (t += 5)).state;
        let local: EngineState = { def: D, events: [], dev: 'local', by: 'l' };
        local = importEvents(local, remote.events).state;
        const out = reduce(local, { type: 'count', sku: 'S1', loc: 'A', op: 'add', qty: 1 }, 5);
        const written = out.emitted[0]!;
        for (const e of remote.events) {
          expect(
            written.wall > e.wall || (written.wall === e.wall && written.logical > e.logical),
          ).toBe(true);
        }
      }),
    );
  });
});
