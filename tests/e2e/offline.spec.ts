import { expect, test } from '@playwright/test';

test('installed app reloads and works offline under the sub-path, with the right SW scope and manifest', async ({
  page,
  context,
  baseURL,
}) => {
  const base = new URL(baseURL!);
  await page.goto('./');
  await expect(page.getByTestId('load-demo')).toBeVisible();

  // Wait for the worker to install and take control of the page.
  const scope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.scope;
  });
  expect(scope).toBe(new URL('./', base).href);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // Manifest and icons resolve under the sub-path.
  const manifestUrl = await page.evaluate(
    () => (document.querySelector('link[rel=manifest]') as HTMLLinkElement).href,
  );
  expect(manifestUrl).toBe(new URL('manifest.webmanifest', base).href);
  const manifest = await (await page.request.get(manifestUrl)).json();
  expect(manifest.start_url).toBe('./');
  for (const icon of manifest.icons) {
    const res = await page.request.get(new URL(icon.src, manifestUrl).href);
    expect(res.status(), icon.src).toBe(200);
  }

  // Offline: full reload, then use the app.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('load-demo')).toBeVisible();
  await page.getByTestId('load-demo').click();
  await expect(page.getByTestId('start-count')).toBeVisible();
  await page.getByTestId('start-count').click();
  const input = page.getByTestId('scan-input');
  await input.fill('s');
  await expect(page.getByRole('list', { name: 'Matching items' })).toBeHidden();
  await input.fill('hammer');
  await expect(page.getByRole('list', { name: 'Matching items' })).toBeVisible();
  // A deep link also loads from the cache while offline.
  await page.goto('#/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await context.setOffline(false);
});
