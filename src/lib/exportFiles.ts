import type { SessionDef } from '../core/types';
import type { VarianceRow } from '../core/variance';
import { safeCell, toCsv } from './csv';
import { centsToDecimal } from './money';

const pct = (bps: number | null) =>
  bps === null
    ? ''
    : `${bps < 0 ? '-' : ''}${Math.trunc(Math.abs(bps) / 100)}.${String(Math.abs(bps) % 100).padStart(2, '0')}`;

/**
 * Adjustment lines ready to import into an accounting or ERP tool: one row per item
 * whose counted quantity differs from the books. adjustment_qty is counted - expected,
 * so a negative number writes stock down. Text cells are protected against spreadsheet
 * formula injection; numeric cells are written as plain decimals.
 */
export function adjustmentCsv(
  def: SessionDef,
  rows: readonly VarianceRow[],
  uncountedAsZero: boolean,
): string {
  const header = [
    'sku',
    'name',
    'barcode',
    'location',
    'expected_qty',
    'counted_qty',
    'adjustment_qty',
    'unit_cost',
    'adjustment_value',
    'currency',
    'reason',
    'stock_take',
  ];
  const lines = rows
    .filter((r) => r.counted && r.varianceQty !== 0)
    .map((r) => [
      safeCell(r.sku),
      safeCell(r.name),
      r.barcode,
      safeCell(r.location),
      String(r.expectedQty),
      String(r.countedQty),
      String(r.varianceQty),
      r.unitCostCents === null ? '' : centsToDecimal(r.unitCostCents),
      r.unitCostCents === null ? '' : centsToDecimal(r.varianceValueCents),
      def.currency,
      r.isNew
        ? 'New item found in stock-take'
        : uncountedAsZero && r.round === 0
          ? 'Not counted, assumed zero'
          : 'Stock-take variance',
      safeCell(def.name),
    ]);
  return toCsv([header, ...lines], { bom: true });
}

/** Every item with its variance, for review in a spreadsheet. */
export function varianceCsv(def: SessionDef, rows: readonly VarianceRow[]): string {
  const header = [
    'sku',
    'name',
    'location',
    'expected_qty',
    'counted_qty',
    'counted',
    'variance_qty',
    'variance_pct',
    'unit_cost',
    'variance_value',
    'flagged',
    'first_count',
    'currency',
  ];
  const lines = rows.map((r) => [
    safeCell(r.sku),
    safeCell(r.name),
    safeCell(r.location),
    String(r.expectedQty),
    r.counted ? String(r.countedQty) : '',
    r.counted ? 'yes' : 'no',
    r.counted ? String(r.varianceQty) : '',
    pct(r.varianceBps),
    r.unitCostCents === null ? '' : centsToDecimal(r.unitCostCents),
    r.unitCostCents === null || !r.counted ? '' : centsToDecimal(r.varianceValueCents),
    r.flagged ? 'yes' : 'no',
    r.firstCount === null ? '' : String(r.firstCount),
    def.currency,
  ]);
  return toCsv([header, ...lines], { bom: true });
}
