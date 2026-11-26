import { describe, expect, it } from 'vitest';
import { deriveView } from '../../src/core/derive';
import { buildVariance } from '../../src/core/variance';
import { DEFAULT_THRESHOLDS } from '../../src/core/types';
import { parseCsv } from '../../src/lib/csv';
import {
  buildCountFile,
  countFileName,
  parseCountFile,
  serializeCountFile,
} from '../../src/lib/countFile';
import { demoCsv, demoItems, demoSession, simulateTeamCount } from '../../src/lib/demo';
import { adjustmentCsv, varianceCsv } from '../../src/lib/exportFiles';
import { isValidGtin } from '../../src/lib/barcode';
import { importStockCsv } from '../../src/lib/stockImport';
import { count, def, item } from './helpers';

const device = { id: 'dev1', name: 'Counter 1' };

describe('count file', () => {
  const d = def();
  const events = [count({ wall: 1 }), count({ wall: 2, op: 'set', qty: 3, resolved: true })];
  const text = serializeCountFile(buildCountFile(d, events, device, 1234));

  it('round-trips', () => {
    const r = parseCountFile(text);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.session).toEqual(d);
      expect(r.file.events).toEqual(events);
      expect(r.file.device).toEqual(device);
    }
  });
  it('names files predictably without unsafe characters', () => {
    expect(
      countFileName(
        { ...d, name: 'Main Shop / Q1 "count"' },
        'Amina’s phone',
        Date.UTC(2026, 2, 5),
      ),
    ).toBe('stockroom-main-shop-q1-count-amina-s-phone-2026-03-05.json');
  });
  it.each([
    ['not json', 'nope', /not a JSON/],
    ['wrong app', '{"app":"other"}', /not a Stockroom/],
    [
      'future schema',
      JSON.stringify({ ...JSON.parse(text), schema: 2 }),
      /Unsupported file version/,
    ],
    [
      'bad session id',
      JSON.stringify({ ...JSON.parse(text), session: { ...d, id: '../x' } }),
      /session in this file is invalid/,
    ],
    [
      'bad currency',
      JSON.stringify({ ...JSON.parse(text), session: { ...d, currency: 'kes' } }),
      /details/,
    ],
    [
      'bad item',
      JSON.stringify({
        ...JSON.parse(text),
        session: { ...d, items: [{ ...d.items[0], expectedQty: 1.5 }] },
      }),
      /Item 1/,
    ],
    [
      'bad event',
      JSON.stringify({ ...JSON.parse(text), events: [{ ...events[0], qty: 'x' }] }),
      /Event 1/,
    ],
    [
      'huge qty',
      JSON.stringify({ ...JSON.parse(text), events: [{ ...events[0], qty: 1e12 }] }),
      /Event 1/,
    ],
    [
      'unknown event type',
      JSON.stringify({ ...JSON.parse(text), events: [{ ...events[0], t: 'drop-table' }] }),
      /Event 1/,
    ],
    [
      'foreign session event',
      JSON.stringify({ ...JSON.parse(text), events: [{ ...events[0], sid: 'other-session' }] }),
      /different session/,
    ],
    ['events not an array', JSON.stringify({ ...JSON.parse(text), events: {} }), /event list/],
  ])('rejects %s', (_name, input, message) => {
    const r = parseCountFile(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(message);
  });
  it('drops unknown properties instead of trusting them', () => {
    const polluted = JSON.parse(text);
    polluted.events[0].__proto__x = 'bad';
    polluted.events[0].extra = { evil: true };
    const r = parseCountFile(JSON.stringify(polluted));
    expect(r.ok && Object.keys(r.file.events[0]!)).not.toContain('extra');
  });
});

describe('exports', () => {
  const items = [
    item('A1', { name: 'Hammer, "claw"', expectedQty: 10, unitCostCents: 125050 }),
    item('=CMD', { name: '=HYPERLINK("http://evil")', expectedQty: 4, unitCostCents: 100 }),
    item('Z', { expectedQty: 5 }),
    item('U', { expectedQty: 5 }),
  ];
  const d = def(items);
  const events = [
    count({ wall: 1, sku: 'A1', op: 'set', qty: 8 }),
    count({ wall: 2, sku: '=CMD', op: 'set', qty: 3 }),
    count({ wall: 3, sku: 'Z', op: 'set', qty: 5 }),
  ];
  const report = buildVariance(deriveView(d, events), DEFAULT_THRESHOLDS);

  it('adjustment CSV has only changed lines, signed quantities and plain decimals', () => {
    const csv = adjustmentCsv(d, report.rows, false);
    expect(csv.startsWith('﻿sku,name,')).toBe(true);
    const rows = parseCsv(csv).rows.map((r) => r.cells);
    expect(rows).toHaveLength(3); // header + 2 changed items (matched Z and uncounted U excluded)
    const a1 = rows.find((r) => r[0] === 'A1')!;
    expect(a1.slice(4, 10)).toEqual(['10', '8', '-2', '1250.50', '-2501.00', 'KES']);
    expect(a1[1]).toBe('Hammer, "claw"');
  });
  it('neutralises spreadsheet formulas in text columns', () => {
    const csv = adjustmentCsv(d, report.rows, false);
    expect(csv).toContain(`'=CMD`);
    expect(csv).toContain(`'=HYPERLINK`);
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
  });
  it('can include uncounted items as zero', () => {
    const r2 = buildVariance(deriveView(d, events), DEFAULT_THRESHOLDS, { uncountedAsZero: true });
    const rows = parseCsv(adjustmentCsv(d, r2.rows, true)).rows.map((r) => r.cells);
    expect(rows.find((r) => r[0] === 'U')![10]).toBe('Not counted, assumed zero');
  });
  it('full variance CSV lists every item and leaves uncounted blank', () => {
    const rows = parseCsv(varianceCsv(d, report.rows)).rows.map((r) => r.cells);
    expect(rows).toHaveLength(5);
    const u = rows.find((r) => r[0] === 'U')!;
    expect(u.slice(4, 7)).toEqual(['', 'no', '']);
    expect(rows.find((r) => r[0] === 'A1')![7]).toBe('-20.00');
  });
});

describe('demo data', () => {
  const items = demoItems();
  it('has about 300 unique SKUs with valid EAN-13 barcodes (loose items have none)', () => {
    expect(items.length).toBeGreaterThanOrEqual(290);
    expect(items.length).toBeLessThanOrEqual(320);
    expect(new Set(items.map((i) => i.sku)).size).toBe(items.length);
    const codes = items.map((i) => i.barcode).filter(Boolean);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.length).toBeLessThan(items.length);
    for (const c of codes) {
      expect(c).toHaveLength(13);
      expect(isValidGtin(c)).toBe(true);
      expect(c.startsWith('2')).toBe(true); // GS1 in-store range
    }
    for (const i of items) expect(Number.isInteger(i.unitCostCents)).toBe(true);
  });
  it('is deterministic', () => {
    expect(demoItems()).toEqual(items);
  });
  it('its CSV imports back to the same items with no errors', () => {
    const r = importStockCsv(demoCsv());
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.items).toEqual(items);
  });
  it('simulated team count produces valid events, overlaps and flagged shrinkage', () => {
    const d = demoSession(1_800_000_000_000);
    const events = simulateTeamCount(d, 1_800_000_000_000);
    expect(parseCountFile(serializeCountFile(buildCountFile(d, events, device, 1))).ok).toBe(true);
    const v = deriveView(d, events);
    expect(v.contributors).toHaveLength(2);
    expect(v.conflicts.length).toBeGreaterThan(0);
    const rep = buildVariance(v, DEFAULT_THRESHOLDS);
    expect(rep.summary.flagged).toBeGreaterThan(0);
    expect(rep.summary.itemsUncounted).toBeGreaterThan(0);
    expect(simulateTeamCount(d, 1_800_000_000_000)).toEqual(events);
  });
});
