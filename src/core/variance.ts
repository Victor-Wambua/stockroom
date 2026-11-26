import type { SessionView } from './derive';
import type { Thresholds } from './types';

export interface VarianceRow {
  sku: string;
  name: string;
  barcode: string;
  location: string;
  isNew: boolean;
  expectedQty: number;
  countedQty: number;
  counted: boolean;
  /** counted - expected. Negative = short (shrinkage). */
  varianceQty: number;
  unitCostCents: number | null;
  expectedValueCents: number;
  countedValueCents: number;
  /** variance in cents. 0 when the cost is unknown. */
  varianceValueCents: number;
  /** variance / expected in basis points. null when nothing was expected. */
  varianceBps: number | null;
  flagged: boolean;
  reasons: string[];
  /** Round-1 count, present when a recount replaced it. */
  firstCount: number | null;
  round: number;
}

export interface VarianceSummary {
  itemsTotal: number;
  /** Rows included in the money totals. */
  itemsIncluded: number;
  itemsUncounted: number;
  matched: number;
  short: number;
  over: number;
  flagged: number;
  expectedValueCents: number;
  countedValueCents: number;
  netVarianceCents: number;
  /** Sum of the value of shortages (a positive number). */
  shrinkCents: number;
  overageCents: number;
  /** shrink as basis points of expected value of included rows. */
  shrinkBps: number | null;
  unitsShort: number;
  unitsOver: number;
  itemsWithoutCost: number;
}

export interface VarianceReport {
  rows: VarianceRow[];
  summary: VarianceSummary;
  byLocation: { location: string; shrinkCents: number; overageCents: number; flagged: number }[];
}

export interface VarianceOptions {
  /** Treat items nobody counted as zero on hand. Off by default: uncounted is not the same as missing. */
  uncountedAsZero?: boolean;
}

/** Integer basis points of a/b, rounded half away from zero. */
export function bps(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  const scaled = (Math.abs(numerator) * 10000) / Math.abs(denominator);
  const rounded = Math.round(scaled);
  return numerator < 0 !== denominator < 0 ? -rounded : rounded;
}

export function buildVariance(
  view: SessionView,
  thresholds: Thresholds,
  options: VarianceOptions = {},
): VarianceReport {
  const rows: VarianceRow[] = [];
  for (const it of view.items) {
    const included = it.counted || options.uncountedAsZero === true;
    const countedQty = it.counted ? it.qty : 0;
    const varianceQty = included ? countedQty - it.expectedQty : 0;
    const cost = it.unitCostCents ?? 0;
    const varianceBps = included ? bps(varianceQty, it.expectedQty) : null;
    const varianceValueCents = varianceQty * cost || 0; // `|| 0` turns -0 into 0

    const reasons: string[] = [];
    if (included && varianceQty !== 0) {
      if (it.expectedQty === 0) reasons.push('unexpected stock');
      else if (varianceBps !== null && Math.abs(varianceBps) >= thresholds.pctBps) {
        reasons.push('percentage');
      }
      if (
        thresholds.valueCents > 0 &&
        it.unitCostCents !== null &&
        Math.abs(varianceValueCents) >= thresholds.valueCents
      ) {
        reasons.push('value');
      }
    }
    rows.push({
      sku: it.sku,
      name: it.name,
      barcode: it.barcode,
      location: it.location,
      isNew: it.isNew,
      expectedQty: it.expectedQty,
      countedQty,
      counted: included,
      varianceQty,
      unitCostCents: it.unitCostCents,
      expectedValueCents: it.expectedQty * cost,
      countedValueCents: included ? countedQty * cost : 0,
      varianceValueCents,
      varianceBps,
      flagged: reasons.length > 0,
      reasons,
      firstCount: it.round > 1 ? it.firstCount : null,
      round: it.round,
    });
  }

  // Most value at risk first; ties by units, then SKU so the order is stable.
  rows.sort(
    (a, b) =>
      Math.abs(b.varianceValueCents) - Math.abs(a.varianceValueCents) ||
      Math.abs(b.varianceQty) - Math.abs(a.varianceQty) ||
      a.sku.localeCompare(b.sku),
  );

  // BigInt keeps the sums exact even for very large books.
  let expected = 0n;
  let counted = 0n;
  let shrink = 0n;
  let over = 0n;
  const s: VarianceSummary = {
    itemsTotal: rows.length,
    itemsIncluded: 0,
    itemsUncounted: 0,
    matched: 0,
    short: 0,
    over: 0,
    flagged: 0,
    expectedValueCents: 0,
    countedValueCents: 0,
    netVarianceCents: 0,
    shrinkCents: 0,
    overageCents: 0,
    shrinkBps: null,
    unitsShort: 0,
    unitsOver: 0,
    itemsWithoutCost: 0,
  };
  const loc = new Map<string, { shrink: bigint; over: bigint; flagged: number }>();
  for (const r of rows) {
    if (!r.counted) {
      s.itemsUncounted++;
      continue;
    }
    s.itemsIncluded++;
    if (r.unitCostCents === null) s.itemsWithoutCost++;
    expected += BigInt(r.expectedValueCents);
    counted += BigInt(r.countedValueCents);
    const l = loc.get(r.location) ?? { shrink: 0n, over: 0n, flagged: 0 };
    if (r.varianceQty === 0) s.matched++;
    else if (r.varianceQty < 0) {
      s.short++;
      s.unitsShort += -r.varianceQty;
      shrink += BigInt(-r.varianceValueCents);
      l.shrink += BigInt(-r.varianceValueCents);
    } else {
      s.over++;
      s.unitsOver += r.varianceQty;
      over += BigInt(r.varianceValueCents);
      l.over += BigInt(r.varianceValueCents);
    }
    if (r.flagged) {
      s.flagged++;
      l.flagged++;
    }
    loc.set(r.location, l);
  }
  s.expectedValueCents = Number(expected);
  s.countedValueCents = Number(counted);
  s.netVarianceCents = Number(counted - expected);
  s.shrinkCents = Number(shrink);
  s.overageCents = Number(over);
  s.shrinkBps = bps(s.shrinkCents, s.expectedValueCents);

  const byLocation = [...loc.entries()]
    .map(([location, v]) => ({
      location,
      shrinkCents: Number(v.shrink),
      overageCents: Number(v.over),
      flagged: v.flagged,
    }))
    .sort((a, b) => b.shrinkCents - a.shrinkCents || a.location.localeCompare(b.location));

  return { rows, summary: s, byLocation };
}
