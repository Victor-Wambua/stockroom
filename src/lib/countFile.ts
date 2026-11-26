import type { Item, SEvent, SessionDef } from '../core/types';
import { MAX_CENTS, MAX_QTY } from './money';

export const COUNT_FILE_SCHEMA = 1;
const MAX_FILE_CHARS = 25 * 1024 * 1024;
const MAX_EVENTS = 200_000;
const MAX_ITEMS = 50_000;

export interface CountFile {
  app: 'stockroom';
  schema: number;
  exportedAt: number;
  device: { id: string; name: string };
  session: SessionDef;
  events: SEvent[];
}

export function buildCountFile(
  session: SessionDef,
  events: readonly SEvent[],
  device: { id: string; name: string },
  now: number,
): CountFile {
  return {
    app: 'stockroom',
    schema: COUNT_FILE_SCHEMA,
    exportedAt: now,
    device,
    session,
    events: events.filter((e) => e.sid === session.id),
  };
}

export const serializeCountFile = (file: CountFile): string => JSON.stringify(file);

export function countFileName(session: SessionDef, deviceName: string, now: number): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'x';
  const day = new Date(now).toISOString().slice(0, 10);
  return `stockroom-${slug(session.name)}-${slug(deviceName)}-${day}.json`;
}

export type ParseResult = { ok: true; file: CountFile } | { ok: false; error: string };

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max;
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function readItem(v: unknown): Item | null {
  if (!isRec(v)) return null;
  const { sku, name, barcode, location, expectedQty, unitCostCents } = v;
  if (!str(sku, 64, 1) || !str(name, 200, 1) || !str(barcode, 64) || !str(location, 80, 1))
    return null;
  if (!int(expectedQty, 0, MAX_QTY)) return null;
  if (unitCostCents !== null && !int(unitCostCents, 0, MAX_CENTS)) return null;
  return {
    sku,
    name,
    barcode,
    location,
    expectedQty,
    unitCostCents: unitCostCents as number | null,
  };
}

function readEvent(v: unknown): SEvent | null {
  if (!isRec(v)) return null;
  const { id, sid, dev, wall, logical, by, t } = v;
  if (!str(id, 80, 1) || !str(sid, 64, 1) || !str(dev, 40, 1) || !str(by, 80)) return null;
  if (!int(wall, 0, 8.64e15) || !int(logical, 0, 1e9)) return null;
  const base = { id, sid, dev, wall, logical, by };
  switch (t) {
    case 'count': {
      const { sku, loc, round, op, qty } = v;
      if (!str(sku, 64, 1) || !str(loc, 80, 1) || !int(round, 1, 9)) return null;
      if (op !== 'add' && op !== 'set') return null;
      if (!int(qty, -MAX_QTY, MAX_QTY)) return null;
      const ev: SEvent = { ...base, t, sku, loc, round, op, qty };
      if (v.resolved === true) ev.resolved = true;
      return ev;
    }
    case 'void':
      return str(v.target, 80, 1) ? { ...base, t, target: v.target } : null;
    case 'item': {
      const item = readItem(v.item);
      return item ? { ...base, t, item } : null;
    }
    case 'link':
      return str(v.barcode, 64, 1) && str(v.sku, 64, 1)
        ? { ...base, t, barcode: v.barcode, sku: v.sku }
        : null;
    default:
      return null;
  }
}

/** Strict validation of a file from another device. Never trusts its shape. */
export function parseCountFile(text: string): ParseResult {
  if (text.length > MAX_FILE_CHARS) return { ok: false, error: 'File is too large.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, error: 'This is not a JSON file.' };
  }
  if (!isRec(raw) || raw.app !== 'stockroom') {
    return { ok: false, error: 'This is not a Stockroom count file.' };
  }
  if (raw.schema !== COUNT_FILE_SCHEMA) {
    return {
      ok: false,
      error: `Unsupported file version ${String(raw.schema)}. Update the app on both devices.`,
    };
  }
  const s = raw.session;
  if (!isRec(s) || !str(s.id, 64, 6) || !/^[A-Za-z0-9-]+$/.test(s.id as string)) {
    return { ok: false, error: 'The session in this file is invalid.' };
  }
  if (
    !str(s.name, 120, 1) ||
    !int(s.createdAt, 0, 8.64e15) ||
    typeof s.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(s.currency)
  ) {
    return { ok: false, error: 'The session details in this file are invalid.' };
  }
  if (
    !Array.isArray(s.locations) ||
    s.locations.length > 500 ||
    !s.locations.every((l) => str(l, 80, 1))
  ) {
    return { ok: false, error: 'The session locations in this file are invalid.' };
  }
  if (!Array.isArray(s.items) || s.items.length > MAX_ITEMS) {
    return { ok: false, error: 'The session items in this file are invalid.' };
  }
  const items: Item[] = [];
  for (const [i, it] of s.items.entries()) {
    const item = readItem(it);
    if (!item) return { ok: false, error: `Item ${i + 1} in the session is invalid.` };
    items.push(item);
  }
  if (!Array.isArray(raw.events) || raw.events.length > MAX_EVENTS) {
    return { ok: false, error: 'The event list in this file is invalid or too large.' };
  }
  const events: SEvent[] = [];
  for (const [i, ev] of raw.events.entries()) {
    const event = readEvent(ev);
    if (!event) return { ok: false, error: `Event ${i + 1} in this file is invalid.` };
    if (event.sid !== s.id)
      return { ok: false, error: `Event ${i + 1} belongs to a different session.` };
    events.push(event);
  }
  const d = isRec(raw.device) ? raw.device : {};
  const session: SessionDef = {
    id: s.id as string,
    name: s.name as string,
    createdAt: s.createdAt as number,
    currency: s.currency,
    locations: s.locations as string[],
    items,
  };
  if (s.demo === true) session.demo = true;
  return {
    ok: true,
    file: {
      app: 'stockroom',
      schema: COUNT_FILE_SCHEMA,
      exportedAt: int(raw.exportedAt, 0, 8.64e15) ? raw.exportedAt : 0,
      device: {
        id: str(d.id, 40) ? (d.id as string) : '',
        name: str(d.name, 80) ? (d.name as string) : '',
      },
      session,
      events,
    },
  };
}
