import type { Page } from '@playwright/test';

export interface DemoItem {
  sku: string;
  name: string;
  barcode: string;
  location: string;
  expectedQty: number;
  unitCostCents: number | null;
}

export async function readItems(page: Page): Promise<DemoItem[]> {
  return page.evaluate(
    () =>
      new Promise<DemoItem[]>((resolve, reject) => {
        const open = indexedDB.open('stockroom');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('sessions').objectStore('sessions').getAll();
          get.onsuccess = () => resolve(get.result[0].items);
        };
      }),
  );
}

/** Types a code the way a keyboard-wedge scanner does: fast keystrokes, then Enter. */
export async function wedgeScan(page: Page, code: string): Promise<void> {
  await page.keyboard.type(code, { delay: 2 });
  await page.keyboard.press('Enter');
}

export const kes = (cents: number): string => {
  const abs = Math.abs(cents);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '−' : ''}KES ${whole}.${String(abs % 100).padStart(2, '0')}`;
};

export async function loadDemo(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByTestId('load-demo').click();
  await page.getByTestId('start-count').waitFor();
}
