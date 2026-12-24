const { test, expect, chromium } = require('@playwright/test');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const EXTENSION_PATH = path.resolve(__dirname, '..', 'extension');
const IMAGE_URL = 'https://i.redd.it/landscape.jpg';

// Chrome derives an unpacked extension's ID from the SHA-256 of its path, mapped from hex to a-p.
const extensionId = crypto
  .createHash('sha256')
  .update(EXTENSION_PATH)
  .digest('hex')
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));

const listing = (data) => JSON.stringify({ data: { children: Array(20).fill({ data }) } });

test('share downloads a PNG of the photo and quote', async () => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    acceptDownloads: true,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });

  await context.route('https://www.reddit.com/r/earthporn/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: listing({ url: IMAGE_URL, author: 'photographer', title: 'Lake', permalink: '/r/EarthPorn/comments/1/' }),
    }),
  );
  await context.route('https://www.reddit.com/r/showerthoughts/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: listing({ title: 'A test thought', author: 'thinker', permalink: '/r/Showerthoughts/comments/2/' }),
    }),
  );
  // Like the real i.redd.it, the image is served without CORS headers.
  await context.route(IMAGE_URL, (route) =>
    route.fulfill({ contentType: 'image/png', body: fs.readFileSync(path.join(EXTENSION_PATH, 'icon.png')) }),
  );

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`chrome-extension://${extensionId}/index.html`);
  await expect(page.locator('#quote')).toHaveText('"A test thought"');
  await expect(page.locator('#image')).toHaveCSS('background-image', `url("${IMAGE_URL}")`);

  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#share_frame')]);

  expect(download.suggestedFilename()).toBe('ShowerThoughts NewTab.png');
  const png = fs.readFileSync(await download.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(errors).toEqual([]);

  await context.close();
});
