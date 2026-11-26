import { canonicalBarcode } from '../lib/barcode';
import { mergeEvents } from './merge';
import { ALL_LOCATIONS, type CountEvent, type Item, type SEvent, type SessionDef } from './types';

export interface ItemView extends Item {
  /** Added during the count, not in the imported books. */
  isNew: boolean;
  /** First-count (round 1) quantity per location that has any count. */
  byLocation: Record<string, number>;
  /** Total per round. */
  rounds: Record<number, number>;
  counted: boolean;
  /** Highest round that has data, 0 when uncounted. */
  round: number;
  /** Counted quantity from the highest round: what the variance uses. */
  qty: number;
  /** Round-1 total, kept so a blind recount can be compared afterwards. */
  firstCount: number | null;
}

export interface Candidate {
  eventId: string;
  dev: string;
  by: string;
  op: 'add' | 'set';
  qty: number;
  wall: number;
  logical: number;
}

export interface Conflict {
  key: string;
  sku: string;
  loc: string;
  round: number;
  /** set: different devices recorded different absolute counts. overlap: several devices counted the same slot. */
  kind: 'set' | 'overlap';
  candidates: Candidate[];
  /** What the merge currently uses (last write wins) until someone resolves it. */
  effective: number;
}

export interface Contributor {
  dev: string;
  by: string;
  events: number;
  lastWall: number;
}

export interface SessionView {
  items: ItemView[];
  bySku: Record<string, ItemView>;
  /** canonical barcode -> sku */
  barcodes: Record<string, string>;
  conflicts: Conflict[];
  locations: string[];
  contributors: Contributor[];
  /** SKUs that have counts but no item (their item event never arrived). */
  orphans: string[];
  eventCount: number;
  voidedCount: number;
}

const slotKey = (sku: string, loc: string, round: number) => `${sku}\u0000${loc}\u0000${round}`;

/**
 * Pure function from (session definition, any set of events) to what the screens show.
 * It depends only on the *set* of events, never on arrival order, which is what makes
 * merged logs converge on every device.
 *
 * Rules per slot (sku, location, round):
 *   value = latest `set` + sum of `add` events that come after it (by clock order)
 * Events a person undid are tombstoned by `void` events and ignored.
 * Several devices touching one slot is reported as a conflict until a `resolved` set closes it.
 */
export function deriveView(def: SessionDef, events: readonly SEvent[]): SessionView {
  const log = mergeEvents(events.filter((e) => e.sid === def.id));
  const voided = new Set<string>();
  for (const e of log) if (e.t === 'void') voided.add(e.target);
  const live = log.filter((e) => e.t !== 'void' && !voided.has(e.id));

  // Items: books first, then items added during the count (later clock wins per SKU).
  const baseSkus = new Set(def.items.map((i) => i.sku));
  const itemMap = new Map<string, Item & { isNew: boolean }>();
  for (const it of def.items) itemMap.set(it.sku, { ...it, isNew: false });
  for (const e of live) {
    if (e.t === 'item') itemMap.set(e.item.sku, { ...e.item, isNew: !baseSkus.has(e.item.sku) });
  }

  // Barcode index: books, then new items, then explicit links (later link wins).
  const barcodes: Record<string, string> = {};
  const addBarcode = (code: string, sku: string, override: boolean) => {
    const key = canonicalBarcode(code);
    if (key && (override || !(key in barcodes))) barcodes[key] = sku;
  };
  for (const it of def.items) addBarcode(it.barcode, it.sku, false);
  for (const e of live) if (e.t === 'item') addBarcode(e.item.barcode, e.item.sku, false);
  for (const e of live)
    if (e.t === 'link' && itemMap.has(e.sku)) addBarcode(e.barcode, e.sku, true);

  // Group count events into slots (already in canonical order).
  const slots = new Map<string, CountEvent[]>();
  for (const e of live) {
    if (e.t !== 'count') continue;
    const k = slotKey(e.sku, e.loc, e.round);
    const arr = slots.get(k);
    if (arr) arr.push(e);
    else slots.set(k, [e]);
  }

  const views = new Map<string, ItemView>();
  for (const it of itemMap.values()) {
    views.set(it.sku, {
      ...it,
      byLocation: {},
      rounds: {},
      counted: false,
      round: 0,
      qty: 0,
      firstCount: null,
    });
  }

  const conflicts: Conflict[] = [];
  const orphans = new Set<string>();
  const locations = new Set<string>(def.locations);
  for (const it of itemMap.values()) locations.add(it.location);

  for (const evs of slots.values()) {
    const first = evs[0]!;
    let baseIdx = -1;
    let resolvedIdx = -1;
    evs.forEach((e, i) => {
      if (e.op === 'set') baseIdx = i;
      if (e.resolved) resolvedIdx = i;
    });
    let value = baseIdx >= 0 ? evs[baseIdx]!.qty : 0;
    for (let i = baseIdx + 1; i < evs.length; i++) {
      if (evs[i]!.op === 'add') value += evs[i]!.qty;
    }
    value = Math.max(0, value);

    const view = views.get(first.sku);
    if (!view) {
      orphans.add(first.sku);
      continue;
    }
    view.counted = true;
    view.rounds[first.round] = (view.rounds[first.round] ?? 0) + value;
    if (first.round === 1) {
      view.byLocation[first.loc] = (view.byLocation[first.loc] ?? 0) + value;
      if (first.loc !== ALL_LOCATIONS) locations.add(first.loc);
    }

    // The resolution itself counts as a participant, so a later count from anyone else re-opens review.
    const open = evs.slice(Math.max(resolvedIdx, 0));
    const devs = new Set(open.map((e) => e.dev));
    const allSetsAgree =
      open.every((e) => e.op === 'set') && new Set(open.map((e) => e.qty)).size === 1;
    if (devs.size >= 2 && !allSetsAgree) {
      const setValues = new Set(open.filter((e) => e.op === 'set').map((e) => e.qty));
      conflicts.push({
        key: slotKey(first.sku, first.loc, first.round),
        sku: first.sku,
        loc: first.loc,
        round: first.round,
        kind: setValues.size > 1 ? 'set' : 'overlap',
        candidates: open.map((e) => ({
          eventId: e.id,
          dev: e.dev,
          by: e.by,
          op: e.op,
          qty: e.qty,
          wall: e.wall,
          logical: e.logical,
        })),
        effective: value,
      });
    }
  }

  for (const v of views.values()) {
    const rounds = Object.keys(v.rounds).map(Number);
    if (rounds.length > 0) {
      v.round = Math.max(...rounds);
      v.qty = v.rounds[v.round] ?? 0;
      v.firstCount = v.rounds[1] ?? null;
    }
  }

  const contributors = new Map<string, Contributor>();
  for (const e of log) {
    const c = contributors.get(e.dev) ?? { dev: e.dev, by: e.by, events: 0, lastWall: 0 };
    c.events++;
    if (e.wall >= c.lastWall) {
      c.lastWall = e.wall;
      c.by = e.by;
    }
    contributors.set(e.dev, c);
  }

  const items = [...views.values()];
  const bySku: Record<string, ItemView> = {};
  for (const v of items) bySku[v.sku] = v;

  return {
    items,
    bySku,
    barcodes,
    conflicts: conflicts.sort((a, b) => a.key.localeCompare(b.key)),
    locations: [...locations].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    contributors: [...contributors.values()].sort((a, b) => a.dev.localeCompare(b.dev)),
    orphans: [...orphans].sort(),
    eventCount: log.length,
    voidedCount: voided.size,
  };
}

export interface LocationProgress {
  location: string;
  total: number;
  counted: number;
}

/** Progress by home location: how many of the books' items for each place have a count. */
export function locationProgress(view: SessionView): LocationProgress[] {
  const map = new Map<string, LocationProgress>();
  for (const loc of view.locations) map.set(loc, { location: loc, total: 0, counted: 0 });
  for (const it of view.items) {
    const p = map.get(it.location) ?? { location: it.location, total: 0, counted: 0 };
    p.total++;
    if (it.counted) p.counted++;
    map.set(it.location, p);
  }
  return [...map.values()].filter((p) => p.total > 0);
}
