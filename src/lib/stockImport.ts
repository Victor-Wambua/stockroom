import type { Item } from '../core/types';
import { canonicalBarcode, isValidGtin, kindOf } from './barcode';
import { parseCsv } from './csv';
import { MAX_CENTS, MAX_QTY, parseCents } from './money';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 50_000;

export type Field = 'sku' | 'name' | 'barcode' | 'location' | 'expected' | 'cost';

const ALIASES: Record<Field, string[]> = {
  sku: [
    'sku',
    'item code',
    'itemcode',
    'code',
    'product code',
    'item no',
    'item number',
    'id',
    'part number',
    'part no',
  ],
  name: ['name', 'item name', 'description', 'item', 'product', 'product name', 'title'],
  barcode: ['barcode', 'bar code', 'ean', 'ean13', 'upc', 'gtin', 'barcode number'],
  location: ['location', 'bin', 'zone', 'shelf', 'aisle', 'area', 'store location'],
  expected: [
    'expected qty',
    'expected',
    'expected quantity',
    'qty',
    'quantity',
    'on hand',
    'qty on hand',
    'system qty',
    'book qty',
    'stock',
    'stock on hand',
    'soh',
  ],
  cost: ['unit cost', 'cost', 'cost price', 'unit price', 'price', 'buying price'],
};

const norm = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ');

export interface RowIssue {
  /** 1-based line in the file. 0 for file-level problems. */
  line: number;
  field?: Field;
  message: string;
}

export interface ImportResult {
  items: Item[];
  errors: RowIssue[];
  warnings: RowIssue[];
  delimiter: string;
  /** Which header was used for each field, for showing the user. */
  mapping: Partial<Record<Field, string>>;
  rowsRead: number;
  locations: string[];
}

export function importStockCsv(text: string): ImportResult {
  const errors: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const empty = (delimiter = ','): ImportResult => ({
    items: [],
    errors,
    warnings,
    delimiter,
    mapping: {},
    rowsRead: 0,
    locations: [],
  });

  if (text.length > MAX_IMPORT_BYTES) {
    errors.push({ line: 0, message: 'File is larger than 5 MB. Split it and import in parts.' });
    return empty();
  }
  const parsed = parseCsv(text);
  for (const e of parsed.errors) errors.push({ line: e.line, message: e.message });
  const [header, ...body] = parsed.rows;
  if (!header) {
    errors.push({ line: 0, message: 'The file is empty.' });
    return empty(parsed.delimiter);
  }
  if (body.length > MAX_IMPORT_ROWS) {
    errors.push({ line: 0, message: `More than ${MAX_IMPORT_ROWS} rows. Split the file.` });
    return empty(parsed.delimiter);
  }

  // Map headers to fields. First header that matches an alias wins; earlier aliases are preferred.
  const column: Partial<Record<Field, number>> = {};
  const mapping: Partial<Record<Field, string>> = {};
  const headers = header.cells.map(norm);
  for (const field of Object.keys(ALIASES) as Field[]) {
    let bestIdx = -1;
    let bestRank = Infinity;
    headers.forEach((h, idx) => {
      const rank = ALIASES[field].indexOf(h);
      if (rank >= 0 && rank < bestRank && !Object.values(column).includes(idx)) {
        bestRank = rank;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) {
      column[field] = bestIdx;
      mapping[field] = header.cells[bestIdx]!.trim();
    }
  }
  for (const required of ['sku', 'name', 'expected'] as Field[]) {
    if (column[required] === undefined) {
      errors.push({
        line: header.line,
        field: required,
        message: `No "${required === 'expected' ? 'expected qty' : required}" column found. Headers seen: ${header.cells.map((c) => c.trim()).join(', ')}`,
      });
    }
  }
  if (errors.some((e) => e.line === header.line)) return { ...empty(parsed.delimiter), mapping };

  const items: Item[] = [];
  const seenSku = new Map<string, number>();
  const seenBarcode = new Map<string, string>();
  const locations = new Set<string>();
  let totalValue = 0;

  for (const row of body) {
    const get = (f: Field) => (column[f] === undefined ? '' : (row.cells[column[f]!] ?? '').trim());
    const line = row.line;
    const before = errors.length;

    if (row.cells.length > header.cells.length) {
      errors.push({
        line,
        message: `Row has ${row.cells.length} columns but the header has ${header.cells.length}. Check for an unquoted delimiter.`,
      });
      continue;
    }

    const sku = get('sku');
    const name = get('name');
    if (!sku) errors.push({ line, field: 'sku', message: 'SKU is empty' });
    else if (sku.length > 64)
      errors.push({ line, field: 'sku', message: 'SKU is longer than 64 characters' });
    if (!name) errors.push({ line, field: 'name', message: 'Name is empty' });
    else if (name.length > 200)
      errors.push({ line, field: 'name', message: 'Name is longer than 200 characters' });

    const rawQty = get('expected');
    let expectedQty = 0;
    if (rawQty === '')
      errors.push({ line, field: 'expected', message: 'Expected quantity is empty' });
    else if (!/^\d+$/.test(rawQty.replace(/[,\s]/g, ''))) {
      const asNumber = Number(rawQty.replace(/,/g, ''));
      errors.push({
        line,
        field: 'expected',
        message: Number.isNaN(asNumber)
          ? `Expected quantity "${rawQty}" is not a number`
          : asNumber < 0
            ? `Expected quantity ${rawQty} is negative`
            : `Expected quantity ${rawQty} is not a whole number (only whole units are supported)`,
      });
    } else {
      expectedQty = Number(rawQty.replace(/[,\s]/g, ''));
      if (expectedQty > MAX_QTY)
        errors.push({
          line,
          field: 'expected',
          message: `Expected quantity is above ${MAX_QTY.toLocaleString('en')}`,
        });
    }

    let unitCostCents: number | null = null;
    const rawCost = get('cost');
    if (rawCost !== '') {
      unitCostCents = parseCents(rawCost);
      if (unitCostCents === null)
        errors.push({
          line,
          field: 'cost',
          message: `Unit cost "${rawCost}" is not a valid amount`,
        });
      else if (unitCostCents > MAX_CENTS)
        errors.push({ line, field: 'cost', message: 'Unit cost is above 1,000,000' });
    }

    if (sku) {
      const key = sku.toLowerCase();
      const prior = seenSku.get(key);
      if (prior !== undefined)
        errors.push({
          line,
          field: 'sku',
          message: `Duplicate SKU "${sku}" (first seen on line ${prior})`,
        });
    }

    let barcode = '';
    const rawBarcode = get('barcode');
    if (rawBarcode !== '') {
      barcode = canonicalBarcode(rawBarcode);
      if (/^\d+$/.test(barcode)) {
        if ((barcode.length === 7 || barcode.length === 11) && isValidGtin('0' + barcode)) {
          warnings.push({
            line,
            field: 'barcode',
            message: `Barcode ${rawBarcode} may have lost a leading zero in the spreadsheet.`,
          });
        } else if (kindOf(barcode) === null) {
          warnings.push({
            line,
            field: 'barcode',
            message: `Barcode ${rawBarcode} is not 8, 12 or 13 digits. It will still match when scanned.`,
          });
        } else if (!isValidGtin(barcode)) {
          warnings.push({
            line,
            field: 'barcode',
            message: `Barcode ${rawBarcode} has a wrong check digit. A scanner will not read it as typed.`,
          });
        }
      }
      const other = seenBarcode.get(barcode);
      if (other !== undefined && barcode) {
        warnings.push({
          line,
          field: 'barcode',
          message: `Barcode ${rawBarcode} is already used by SKU ${other}. Scans will match the first one.`,
        });
      }
    }

    if (errors.length > before) continue;

    seenSku.set(sku.toLowerCase(), line);
    if (barcode && !seenBarcode.has(barcode)) seenBarcode.set(barcode, sku);
    const location = get('location') || 'Unassigned';
    locations.add(location);
    totalValue += expectedQty * (unitCostCents ?? 0);
    if (totalValue > Number.MAX_SAFE_INTEGER / 1000) {
      errors.push({ line, message: 'Total stock value is too large to handle exactly.' });
      break;
    }
    items.push({ sku, name, barcode, location, expectedQty, unitCostCents });
  }

  if (items.length === 0 && errors.length === 0)
    errors.push({ line: 0, message: 'No data rows found under the header.' });

  return {
    items,
    errors,
    warnings,
    delimiter: parsed.delimiter,
    mapping,
    rowsRead: body.length,
    locations: [...locations].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  };
}
