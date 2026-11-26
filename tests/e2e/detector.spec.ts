import { expect, test } from '@playwright/test';
import { loadDemo, readItems } from './helpers';

// The app's own EAN-13 renderer is checked against the browser's built-in decoder.
// Skipped where the browser has no BarcodeDetector (it is not available in every Chromium build).
test("browser BarcodeDetector decodes the app's rendered labels", async ({ page }) => {
  await loadDemo(page);
  const supported = await page.evaluate(() => 'BarcodeDetector' in window);
  test.skip(!supported, 'BarcodeDetector is not available in this browser build');
  const items = (await readItems(page)).filter((i) => i.barcode).slice(0, 12);
  await page.getByRole('link', { name: 'Print barcode labels', exact: false }).click();
  await expect(page.getByTestId('labels')).toBeVisible();
  const decoded = await page.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Detector = (window as any).BarcodeDetector;
    const detector = new Detector({ formats: ['ean_13'] });
    const out: string[] = [];
    for (const svg of Array.from(document.querySelectorAll('.label-bars svg')).slice(0, 12)) {
      const xml = new XMLSerializer().serializeToString(svg);
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = Math.round((600 * img.naturalHeight) / img.naturalWidth) || 300;
      const c = canvas.getContext('2d')!;
      c.fillStyle = '#fff';
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      const found = await detector.detect(canvas);
      out.push(found[0]?.rawValue ?? '');
    }
    return out;
  });
  expect(decoded).toEqual(items.map((i) => i.barcode));
});
