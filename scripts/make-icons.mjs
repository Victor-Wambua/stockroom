// Renders the PWA icons from the logo mark. Run: PW_CHROMIUM=/path/to/chrome node scripts/make-icons.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const mark = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%" height="100%">
  <rect width="32" height="32" fill="#14213D"/>
  <g transform="translate(${16 - 16 * pad} ${16 - 16 * pad}) scale(${pad})">
    <g fill="#fff">
      <rect x="7" y="8" width="2" height="16" rx="0.5"/><rect x="11" y="8" width="1" height="16"/>
      <rect x="14" y="8" width="3" height="16" rx="0.5"/><rect x="19" y="8" width="1" height="16"/>
      <rect x="22" y="8" width="3" height="16" rx="0.5"/>
    </g>
    <rect x="4" y="14.8" width="24" height="2.6" rx="1.3" fill="#FCA311"/>
  </g>
</svg>`;

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#14213D"/><g fill="#fff"><rect x="7" y="8" width="2" height="16" rx="0.5"/><rect x="11" y="8" width="1" height="16"/><rect x="14" y="8" width="3" height="16" rx="0.5"/><rect x="19" y="8" width="1" height="16"/><rect x="22" y="8" width="3" height="16" rx="0.5"/></g><rect x="4" y="14.8" width="24" height="2.6" rx="1.3" fill="#FCA311"/></svg>\n`;

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/favicon.svg', favicon);

const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
const jobs = [
  ['icon-192.png', 192, 0.86],
  ['icon-512.png', 512, 0.86],
  ['apple-touch-icon.png', 180, 0.86],
  ['maskable-512.png', 512, 0.62], // inside the 80% safe zone
];
for (const [file, size, pad] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;background:#14213D">${mark(pad)}</body>`);
  await page.screenshot({ path: `public/icons/${file}` });
  await page.close();
}
await browser.close();
console.log('icons written');
