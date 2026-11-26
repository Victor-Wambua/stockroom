import type { SEvent } from './types';

/** Hybrid logical clock: wall-clock milliseconds plus a counter that breaks ties. */
export interface Clock {
  wall: number;
  logical: number;
}

export const ZERO_CLOCK: Clock = { wall: 0, logical: 0 };

/** Next clock value strictly greater than `prev`, tracking `now` when it moves forward. */
export function tick(prev: Clock, now: number): Clock {
  const wall = Math.max(prev.wall, now);
  return { wall, logical: wall === prev.wall ? prev.logical + 1 : 0 };
}

/**
 * The highest clock seen in a log. Because every event carries its clock, a device
 * needs no separate clock state: after importing a file, the next event it writes
 * is automatically ordered after everything it has seen.
 */
export function clockOf(events: readonly SEvent[]): Clock {
  let max = ZERO_CLOCK;
  for (const e of events) {
    if (e.wall > max.wall || (e.wall === max.wall && e.logical > max.logical)) {
      max = { wall: e.wall, logical: e.logical };
    }
  }
  return max;
}

export function eventId(dev: string, clock: Clock): string {
  return `${dev}-${clock.wall.toString(36)}-${clock.logical}`;
}

/** Total order on events: clock, then device, then id. Identical on every device. */
export function compareEvents(a: SEvent, b: SEvent): number {
  if (a.wall !== b.wall) return a.wall - b.wall;
  if (a.logical !== b.logical) return a.logical - b.logical;
  if (a.dev !== b.dev) return a.dev < b.dev ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}
