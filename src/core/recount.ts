import type { SessionView } from './derive';
import type { Thresholds } from './types';
import { buildVariance, type VarianceRow } from './variance';

/**
 * Items to recount, ranked by value at risk **using the first count only**.
 * Ranking on the latest count would make an item drop out of the queue the moment
 * it is recounted, which would hide the very items the lead wants to review.
 */
export function recountQueue(
  view: SessionView,
  thresholds: Thresholds,
  limit: number,
): VarianceRow[] {
  const firstRound: SessionView = {
    ...view,
    items: view.items.map((i) => {
      const first = i.rounds[1];
      return first === undefined
        ? { ...i, counted: false, qty: 0, round: 0 }
        : { ...i, counted: true, qty: first, round: 1 };
    }),
  };
  return buildVariance(firstRound, thresholds)
    .rows.filter((r) => r.flagged)
    .slice(0, limit);
}
