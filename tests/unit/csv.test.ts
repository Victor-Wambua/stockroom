import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseCsv, safeCell, toCsv } from '../../src/lib/csv';
import { importStockCsv } from '../../src/lib/stockImport';

const cells = (text: string) => parseCsv(text).rows.map((r) => r.cells);

describe('parseCsv', () => {
  it('reads plain rows with LF and CRLF', () => {
    expect(cells('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(cells('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('strips a UTF-8 BOM', () => {
    expect(cells('﻿sku,name\nA,B')[0]).toEqual(['sku', 'name']);
  });
  it('handles quotes, doubled quotes, delimiters and newlines inside fields', () => {
    const r = cells('sku,name\nA1,"Bolt, M8 ""zinc"""\nA2,"two\nlines"\n');
    expect(r[1]).toEqual(['A1', 'Bolt, M8 "zinc"']);
    expect(r[2]).toEqual(['A2', 'two\nlines']);
  });
  it('detects semicolons, tabs and pipes', () => {
    expect(parseCsv('a;b;c\n1;2;3').delimiter).toBe(';');
    expect(parseCsv('a\tb\n1\t2').delimiter).toBe('\t');
    expect(parseCsv('a|b\n1|2').delimiter).toBe('|');
    expect(detectDelimiter('"a,b,c";d;e')).toBe(';');
  });
  it('honours an Excel sep= hint and keeps line numbers right', () => {
    const r = parseCsv('sep=;\nsku;name\nA;B');
    expect(r.delimiter).toBe(';');
    expect(r.rows[0]).toEqual({ line: 2, cells: ['sku', 'name'] });
  });
  it('skips blank lines but keeps the real line number of later rows', () => {
    const r = parseCsv('a,b\n\n1,2\n   \n3,4');
    expect(r.rows.map((x) => x.line)).toEqual([1, 3, 5]);
  });
  it('keeps empty trailing fields and a final line without newline', () => {
    expect(cells('a,b,\n1,,')).toEqual([
      ['a', 'b', ''],
      ['1', '', ''],
    ]);
  });
  it('reports an unterminated quote with its starting line', () => {
    const r = parseCsv('a,b\n1,"oops\n2,3');
    expect(r.errors).toEqual([{ line: 2, message: 'Quoted field is never closed' }]);
  });
  it('keeps a stray quote inside an unquoted field', () => {
    expect(cells('12" pipe,x')[0]).toEqual(['12" pipe', 'x']);
  });
  it('accounts for lines inside quoted fields', () => {
    const r = parseCsv('a,b\n"x\ny",1\nlast,2');
    expect(r.rows.map((x) => x.line)).toEqual([1, 2, 4]);
  });
  it('property: toCsv then parseCsv round-trips any text, including quotes and newlines', () => {
    const field = fc.string({
      unit: fc.constantFrom('a', 'b', ' ', ',', ';', '"', '\n', '\r', '1', 'é', '😀'),
      maxLength: 12,
    });
    fc.assert(
      fc.property(
        fc.array(fc.array(field, { minLength: 2, maxLength: 4 }), { minLength: 1, maxLength: 6 }),
        (rows) => {
          // A row of only blank cells is dropped by design (blank line), so skip that shape.
          fc.pre(rows.every((r) => r.some((c) => c.trim() !== '')));
          const width = rows[0]!.length;
          const same = rows.map((r) =>
            r.slice(0, width).concat(Array(Math.max(0, width - r.length)).fill('x')),
          );
          const parsed = parseCsv(toCsv(same), ',').rows.map((r) => r.cells);
          expect(parsed).toEqual(same);
        },
      ),
    );
  });
});

describe('safeCell', () => {
  it('defuses spreadsheet formulas', () => {
    expect(safeCell('=HYPERLINK("http://x")')).toBe(`'=HYPERLINK("http://x")`);
    expect(safeCell('+1')).toBe("'+1");
    expect(safeCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(safeCell('-2+3')).toBe("'-2+3");
    expect(safeCell('Hammer')).toBe('Hammer');
  });
});

describe('importStockCsv', () => {
  const header = 'SKU,Name,Barcode,Location,Expected Qty,Unit Cost\n';

  it('imports a clean file and maps headers', () => {
    const r = importStockCsv(
      header + 'A1,Hammer,4006381333931,Aisle 1,12,"1,250.50"\nA2,Nails,,Aisle 2,100,\n',
    );
    expect(r.errors).toEqual([]);
    expect(r.items).toEqual([
      {
        sku: 'A1',
        name: 'Hammer',
        barcode: '4006381333931',
        location: 'Aisle 1',
        expectedQty: 12,
        unitCostCents: 125050,
      },
      {
        sku: 'A2',
        name: 'Nails',
        barcode: '',
        location: 'Aisle 2',
        expectedQty: 100,
        unitCostCents: null,
      },
    ]);
    expect(r.locations).toEqual(['Aisle 1', 'Aisle 2']);
  });
  it('accepts alternative headers, semicolons and decimal commas', () => {
    const r = importStockCsv(
      'Item Code;Description;EAN;Bin;On Hand;Cost Price\nX;Saw;4006381333931;B1;5;12,5\n',
    );
    expect(r.errors).toEqual([]);
    expect(r.delimiter).toBe(';');
    expect(r.items[0]).toMatchObject({
      sku: 'X',
      name: 'Saw',
      location: 'B1',
      expectedQty: 5,
      unitCostCents: 1250,
    });
  });
  it('reports row-level errors with line numbers and keeps the good rows', () => {
    const r = importStockCsv(
      header +
        ',NoSku,,A,1,\nB1,,,A,1,\nB2,Fine,,A,abc,\nB3,Neg,,A,-4,\nB4,Frac,,A,2.5,\nB5,BadCost,,A,1,12x\nB6,Good,,A,3,1\nB6,Dup,,A,3,1\n',
    );
    expect(r.items.map((i) => i.sku)).toEqual(['B6']);
    expect(r.errors.map((e) => [e.line, e.field])).toEqual([
      [2, 'sku'],
      [3, 'name'],
      [4, 'expected'],
      [5, 'expected'],
      [6, 'expected'],
      [7, 'cost'],
      [9, 'sku'],
    ]);
    expect(r.errors[3]!.message).toMatch(/negative/);
    expect(r.errors[6]!.message).toMatch(/line 8/);
  });
  it('fails clearly when required columns are missing', () => {
    const r = importStockCsv('foo,bar\n1,2\n');
    expect(r.items).toEqual([]);
    expect(r.errors.map((e) => e.field)).toEqual(['sku', 'name', 'expected']);
    expect(r.errors[0]!.message).toContain('Headers seen: foo, bar');
  });
  it('handles empty and header-only files', () => {
    expect(importStockCsv('').errors[0]!.message).toMatch(/empty/);
    expect(importStockCsv(header).errors[0]!.message).toMatch(/No data rows/);
  });
  it('warns about barcode problems without rejecting the row', () => {
    const r = importStockCsv(
      header +
        'A,One,4006381333932,L,1,\nB,Two,400638133393,L,1,\nC,Three,1234567,L,1,\nD,Four,4006381333931,L,1,\nE,Five,4006381333931,L,1,\nF,Six,1234565,L,1,\n',
    );
    expect(r.items).toHaveLength(6);
    const msgs = r.warnings.map((w) => w.message);
    expect(msgs[0]).toMatch(/wrong check digit/);
    expect(msgs.some((m) => /not 8, 12 or 13 digits/.test(m))).toBe(true);
    expect(msgs.some((m) => /already used by SKU D/.test(m))).toBe(true);
    expect(msgs.some((m) => /lost a leading zero/.test(m))).toBe(true);
  });
  it('flags rows with too many columns (unquoted delimiter)', () => {
    const r = importStockCsv(header + 'A,Bolt, M8,,L,1,2,9\n');
    expect(r.errors[0]!.message).toMatch(/columns/);
  });
  it('survives a BOM, CRLF and quoted multi-line names', () => {
    const r = importStockCsv('﻿sku,name,expected qty\r\nA,"Line one\nline two",4\r\n');
    expect(r.errors).toEqual([]);
    expect(r.items[0]!.name).toBe('Line one\nline two');
  });
  it('defaults a missing location column to Unassigned', () => {
    const r = importStockCsv('sku,name,qty\nA,B,1\n');
    expect(r.items[0]!.location).toBe('Unassigned');
  });
  it('rejects absurd quantities and oversize files', () => {
    expect(importStockCsv('sku,name,qty\nA,B,99999999\n').errors[0]!.message).toMatch(/above/);
    expect(importStockCsv('x'.repeat(5 * 1024 * 1024 + 1)).errors[0]!.message).toMatch(/5 MB/);
  });
});
