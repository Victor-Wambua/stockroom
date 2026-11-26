import { compareEvents } from './clock';
import type { SEvent } from './types';

/** JSON with sorted keys, so two equal events always serialise identically. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Merge any number of event logs into one canonical log.
 *
 * The log is a grow-only set keyed by event id, so merging is a set union:
 *   commutative   merge(a, b) = merge(b, a)
 *   associative   merge(merge(a, b), c) = merge(a, merge(b, c))
 *   idempotent    merge(a, a) = a
 * The result is sorted by (clock, device, id), so it is also byte-identical
 * on every device. If two events claim the same id but differ (a corrupt or
 * hand-edited file), the one with the greater serialisation wins, which is
 * still deterministic and order-independent.
 */
export function mergeEvents(...logs: readonly (readonly SEvent[])[]): SEvent[] {
  const byId = new Map<string, { event: SEvent; key: string }>();
  for (const log of logs) {
    for (const event of log) {
      const key = stableStringify(event);
      const prior = byId.get(event.id);
      if (!prior || key > prior.key) byId.set(event.id, { event, key });
    }
  }
  return [...byId.values()].map((v) => v.event).sort(compareEvents);
}

/** How many events in `incoming` are new to `existing`. */
export function countNew(existing: readonly SEvent[], incoming: readonly SEvent[]): number {
  const have = new Set(existing.map((e) => e.id));
  let n = 0;
  for (const e of incoming) if (!have.has(e.id)) n++;
  return n;
}
