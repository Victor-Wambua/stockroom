import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { kes, loadDemo, readItems, wedgeScan } from './helpers';

test('two phones count with wedge scanners, the lead merges, and the variance report matches the arithmetic', async ({
  browser,
}, testInfo) => {
  const lead = await (await browser.newContext({ ...testInfo.project.use })).newPage();
  const crew = await (await browser.newContext({ ...testInfo.project.use })).newPage();

  // Lead loads the demo books and hands the (empty) session file to the second phone.
  await loadDemo(lead);
  const items = await readItems(lead);
  expect(items.length).toBeGreaterThanOrEqual(290);
  await lead.getByRole('link', { name: 'Merge', exact: false }).first().click();
  const [startDl] = await Promise.all([
    lead.waitForEvent('download'),
    lead.getByTestId('export-counts').click(),
  ]);
  const startFile = testInfo.outputPath('start.json');
  await startDl.saveAs(startFile);

  await crew.goto('./');
  await crew.getByTestId('join-file').setInputFiles(startFile);
  await expect(crew.getByTestId('start-count')).toBeVisible();

  // Pick items that all have barcodes and sit in the first location (the default counting location).
  const firstLoc = items[0]!.location;
  const pool = items.filter((i) => i.barcode && i.location === firstLoc);
  const [i0, i1, i2, i3, i4, i5] = pool;

  // --- Lead counts: wedge scanner types into the page with nothing focused.
  await lead.getByRole('link', { name: 'Count', exact: true }).click();
  await lead.getByTestId('status').click(); // move focus off the input, like tapping elsewhere
  for (const [it, n] of [
    [i0!, 3],
    [i1!, 2],
    [i2!, 1],
  ] as const) {
    for (let k = 0; k < n; k++) await wedgeScan(lead, it.barcode);
    await expect(lead.getByTestId('status')).toContainText(`${it.name}: ${n} counted`);
  }
  // Absolute total through the keypad for a shared item.
  await wedgeScan(lead, i3!.barcode);
  await lead.getByTestId('set-total').click();
  await lead.getByRole('button', { name: '2', exact: true }).click();
  await lead.getByRole('button', { name: 'Save total' }).click();
  await expect(lead.getByTestId('count-here')).toHaveText('2');
  // An unknown barcode: add as a new item.
  await wedgeScan(lead, '9999999999999');
  await expect(lead.getByRole('dialog')).toContainText('Unknown barcode');
  await lead.getByTestId('mode-new').click();
  await lead.getByTestId('new-name').fill('Mystery bolt');
  await lead.getByTestId('add-new').click();
  await expect(lead.getByTestId('status')).toContainText('Mystery bolt: 1 counted');
  // Undo a mis-scan.
  await wedgeScan(lead, i0!.barcode);
  await expect(lead.getByTestId('status')).toContainText(`${i0!.name}: 4 counted`);
  await lead.getByTestId('undo').click();
  await expect(lead.getByTestId('status')).toContainText('undone');

  // --- Second phone counts independently (offline-style: no network needed).
  await crew.getByTestId('start-count').click();
  await crew.getByTestId('status').click();
  await wedgeScan(crew, i3!.barcode);
  await crew.getByTestId('set-total').click();
  await crew.getByRole('button', { name: '3', exact: true }).click();
  await crew.getByRole('button', { name: 'Save total' }).click();
  for (const [it, n] of [
    [i4!, 2],
    [i5!, 4],
  ] as const) {
    for (let k = 0; k < n; k++) await wedgeScan(crew, it.barcode);
  }
  await crew.getByRole('link', { name: 'Merge', exact: false }).first().click();
  const [crewDl] = await Promise.all([
    crew.waitForEvent('download'),
    crew.getByTestId('export-counts').click(),
  ]);
  const crewFile = testInfo.outputPath('crew.json');
  await crewDl.saveAs(crewFile);
  expect(JSON.parse(readFileSync(crewFile, 'utf8')).events.length).toBeGreaterThan(0);

  // --- Lead merges the file, twice. The second import must change nothing.
  await lead.getByRole('link', { name: 'Merge', exact: false }).first().click();
  await lead.getByTestId('import-counts').setInputFiles(crewFile);
  await expect(lead.getByTestId('import-log')).toContainText('merged 8 new events');
  await lead.getByTestId('import-counts').setInputFiles(crewFile);
  await expect(lead.getByTestId('import-log').locator('li').first()).toContainText(
    'already merged, nothing new',
  );

  // The shared item now needs review: 2 vs 3. Accept 3.
  const conflicts = lead.getByTestId('conflicts');
  await expect(conflicts).toContainText('Different totals');
  await conflicts.getByRole('button', { name: 'Use 3', exact: true }).click();
  await expect(conflicts).toContainText('No conflicts');

  // --- Variance report equals an independent calculation.
  const counted = new Map<string, number>([
    [i0!.sku, 3],
    [i1!.sku, 2],
    [i2!.sku, 1],
    [i3!.sku, 3],
    [i4!.sku, 2],
    [i5!.sku, 4],
  ]);
  let shrink = 0;
  let over = 0;
  for (const [sku, qty] of counted) {
    const it = items.find((x) => x.sku === sku)!;
    const diff = (qty - it.expectedQty) * (it.unitCostCents ?? 0);
    if (diff < 0) shrink += -diff;
    else over += diff;
  }
  await lead.getByRole('link', { name: 'Variance', exact: true }).click();
  await expect(lead.getByTestId('shrink')).toHaveText(kes(-shrink));
  await expect(lead.getByTestId('net')).toHaveText(kes(over - shrink)); // the new item has no cost, so adds 0
  await expect(lead.getByTestId('summary')).toContainText('7/301');
  await expect(lead.getByTestId('variance-list')).toBeVisible();

  // Adjustment CSV: one line per counted item that differs from the books (new item included).
  const [csvDl] = await Promise.all([
    lead.waitForEvent('download'),
    lead.getByTestId('export-adjustments').click(),
  ]);
  const csvFile = testInfo.outputPath('adjustments.csv');
  await csvDl.saveAs(csvFile);
  const csv = readFileSync(csvFile, 'utf8');
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const lines = csv.trim().split('\r\n');
  const expectedChanged =
    [...counted].filter(([sku, q]) => q !== items.find((x) => x.sku === sku)!.expectedQty).length +
    1;
  expect(lines).toHaveLength(1 + expectedChanged);
  expect(lines[0]).toContain('adjustment_qty');
  expect(csv).toContain('Mystery bolt');

  // Blind recount screen never shows counts or expected numbers.
  await lead.getByTestId('recount-link').click();
  await expect(lead.getByTestId('recount-progress')).toContainText('recounted');
  const first = lead.getByTestId('recount-item').first();
  await expect(first).not.toContainText(/expected|counted \d/i);
  await first.click();
  await lead.getByRole('button', { name: '5', exact: true }).click();
  await lead.getByRole('button', { name: 'Save recount' }).click();
  await expect(lead.getByTestId('recount-progress')).toContainText('1 of');
});
