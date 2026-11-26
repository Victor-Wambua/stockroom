export interface Item {
  sku: string;
  name: string;
  /** Canonical barcode ('' when the item has none). */
  barcode: string;
  /** Home location (bin, aisle, zone) from the books. */
  location: string;
  expectedQty: number;
  /** Unit cost in minor units, or null when unknown. */
  unitCostCents: number | null;
}

/** Everything a counting device needs to join a stock-take. Immutable once created. */
export interface SessionDef {
  id: string;
  name: string;
  createdAt: number;
  currency: string;
  locations: string[];
  items: Item[];
  demo?: boolean;
}

interface EventBase {
  /** Globally unique: `${dev}-${wall base36}-${logical}`. */
  id: string;
  /** Session this event belongs to. */
  sid: string;
  /** Device that wrote it. */
  dev: string;
  /** Hybrid logical clock: wall ms and a tiebreak counter. */
  wall: number;
  logical: number;
  /** Counter name typed by the person using the device. */
  by: string;
}

export interface CountEvent extends EventBase {
  t: 'count';
  sku: string;
  /** Location counted in. Recounts (round 2 and up) use '*' = all locations. */
  loc: string;
  /** 1 = first count. 2+ = blind recounts. */
  round: number;
  /** add: delta (scans are +1). set: absolute count for this slot. */
  op: 'add' | 'set';
  qty: number;
  /** A reviewer's decision that closes a conflict. */
  resolved?: boolean;
}

export interface VoidEvent extends EventBase {
  t: 'void';
  target: string;
}

export interface ItemEvent extends EventBase {
  t: 'item';
  item: Item;
}

export interface LinkEvent extends EventBase {
  t: 'link';
  barcode: string;
  sku: string;
}

export type SEvent = CountEvent | VoidEvent | ItemEvent | LinkEvent;

export const ALL_LOCATIONS = '*';

export interface Thresholds {
  /** Flag when |variance| is at least this many basis points of expected. */
  pctBps: number;
  /** Flag when |variance value| is at least this many cents. 0 disables. */
  valueCents: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { pctBps: 500, valueCents: 100_000 };
