import { canonicalBarcode } from '../lib/barcode';
import { MAX_QTY } from '../lib/money';
import { clockOf, eventId, tick } from './clock';
import { mergeEvents } from './merge';
import { ALL_LOCATIONS, type Item, type SEvent, type SessionDef } from './types';

export interface EngineState {
  def: SessionDef;
  /** Canonical, merged log for this session. */
  events: SEvent[];
  dev: string;
  /** Name of the person counting, shown to the lead during review. */
  by: string;
}

export type Action =
  | { type: 'count'; sku: string; loc: string; op: 'add' | 'set'; qty: number; round?: number }
  | { type: 'undo' }
  | { type: 'addItem'; item: Item }
  | { type: 'link'; barcode: string; sku: string }
  | { type: 'resolve'; sku: string; loc: string; round: number; qty: number };

export interface Outcome {
  state: EngineState;
  /** Events written by this action (to persist). */
  emitted: SEvent[];
  error?: string;
}

const fail = (state: EngineState, error: string): Outcome => ({ state, emitted: [], error });

function knownItems(state: EngineState): Map<string, Item> {
  const voided = new Set<string>();
  for (const e of state.events) if (e.t === 'void') voided.add(e.target);
  const items = new Map<string, Item>(state.def.items.map((i) => [i.sku, i]));
  for (const e of state.events)
    if (e.t === 'item' && !voided.has(e.id)) items.set(e.item.sku, e.item);
  return items;
}

/**
 * Pure state machine for one device's log. Takes an action and the current time,
 * returns the new state plus the events to persist. Never mutates its input.
 * Invalid actions return the unchanged state and an error message.
 */
export function reduce(state: EngineState, action: Action, now: number): Outcome {
  const base = (): {
    wall: number;
    logical: number;
    id: string;
    sid: string;
    dev: string;
    by: string;
  } => {
    const clock = tick(clockOf(state.events), now);
    return {
      ...clock,
      id: eventId(state.dev, clock),
      sid: state.def.id,
      dev: state.dev,
      by: state.by,
    };
  };
  const commit = (event: SEvent): Outcome => ({
    state: { ...state, events: mergeEvents(state.events, [event]) },
    emitted: [event],
  });

  switch (action.type) {
    case 'count': {
      if (!knownItems(state).has(action.sku)) return fail(state, `Unknown item ${action.sku}`);
      if (!Number.isInteger(action.qty)) return fail(state, 'Quantity must be a whole number');
      const round = action.round ?? 1;
      if (!Number.isInteger(round) || round < 1 || round > 9)
        return fail(state, 'Invalid count round');
      if (
        action.op === 'set'
          ? action.qty < 0 || action.qty > MAX_QTY
          : Math.abs(action.qty) > MAX_QTY
      ) {
        return fail(state, `Quantity must be between 0 and ${MAX_QTY.toLocaleString('en')}`);
      }
      const loc = round >= 2 ? ALL_LOCATIONS : action.loc.trim();
      if (loc === '' || loc.length > 80) return fail(state, 'Choose a location');
      return commit({
        ...base(),
        t: 'count',
        sku: action.sku,
        loc,
        round,
        op: action.op,
        qty: action.qty,
      });
    }
    case 'resolve': {
      if (!knownItems(state).has(action.sku)) return fail(state, `Unknown item ${action.sku}`);
      if (!Number.isInteger(action.qty) || action.qty < 0 || action.qty > MAX_QTY) {
        return fail(state, 'Quantity must be a whole number of 0 or more');
      }
      return commit({
        ...base(),
        t: 'count',
        sku: action.sku,
        loc: action.loc,
        round: action.round,
        op: 'set',
        qty: action.qty,
        resolved: true,
      });
    }
    case 'undo': {
      const voided = new Set<string>();
      for (const e of state.events) if (e.t === 'void') voided.add(e.target);
      for (let i = state.events.length - 1; i >= 0; i--) {
        const e = state.events[i]!;
        if (e.dev === state.dev && e.t !== 'void' && !voided.has(e.id)) {
          return commit({ ...base(), t: 'void', target: e.id });
        }
      }
      return fail(state, 'Nothing to undo on this device');
    }
    case 'addItem': {
      const item = action.item;
      const sku = item.sku.trim();
      const name = item.name.trim();
      if (!sku || sku.length > 64) return fail(state, 'SKU is required (up to 64 characters)');
      if (!name || name.length > 200) return fail(state, 'Name is required (up to 200 characters)');
      const items = knownItems(state);
      for (const k of items.keys()) {
        if (k.toLowerCase() === sku.toLowerCase()) return fail(state, `SKU ${sku} already exists`);
      }
      const barcode = canonicalBarcode(item.barcode);
      return commit({
        ...base(),
        t: 'item',
        item: {
          sku,
          name,
          barcode,
          location: item.location.trim() || 'Unassigned',
          expectedQty: 0,
          unitCostCents: item.unitCostCents,
        },
      });
    }
    case 'link': {
      if (!knownItems(state).has(action.sku)) return fail(state, `Unknown item ${action.sku}`);
      const barcode = canonicalBarcode(action.barcode);
      if (!barcode || barcode.length > 64) return fail(state, 'Invalid barcode');
      return commit({ ...base(), t: 'link', barcode, sku: action.sku });
    }
  }
}

/** Merge events from another device into this state. Returns how many were new. */
export function importEvents(
  state: EngineState,
  incoming: readonly SEvent[],
): { state: EngineState; added: number } {
  const own = new Set(state.events.map((e) => e.id));
  const mine = incoming.filter((e) => e.sid === state.def.id);
  const added = mine.filter((e) => !own.has(e.id)).length;
  return { state: { ...state, events: mergeEvents(state.events, mine) }, added };
}
