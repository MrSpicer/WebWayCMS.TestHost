import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addWidget, createPage, listAll, slugOf, sweep } from '../support/content';
import { open } from '../support/helpers';
import { randomPng } from '../support/images';
import { McpClient } from '../support/mcp';
import { on, RENDERING } from '../support/sites';

// Uploading through the image picker, and what keeps an image's bytes in the media library.
test.use({ storageState: ADMIN_STATE });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Media ';

let web: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  web = await on('localhost');
  mcp = await new McpClient(web).open();
  await sweep(mcp, PREFIX, 'pages', 'images');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages', 'images');
  await web.dispose();
});

const choose = (page: Page, name: string, mimeType: string, buffer: Buffer) =>
  page.locator('[data-image-picker-input]').setInputFiles({ name, mimeType, buffer });

const deleteBytes = async (page: Page, hash: string) =>
  page.request.delete(`/api/media/${hash}`, {
    headers: { RequestVerificationToken: (await page.locator('meta[name="csrf-token"]').getAttribute('content'))! },
  });

test('an uploaded image is shown on a page, served to its own tenant only, and kept while something uses it', async ({ page }) => {
  const title = `${PREFIX}Swatch`;
  await open(page, '/wadmin/images/create');
  await page.getByLabel('Title', { exact: false }).first().fill(title);
  await page.locator('#Slug').fill(slugOf(title));
  await page.locator('#AltText').fill('One plain colour');
  await choose(page, 'swatch.png', 'image/png', randomPng());
  await expect(page.locator('[data-image-picker-preview] img')).toHaveJSProperty('naturalWidth', 8);
  const hash = await page.locator('#BlobHash').inputValue();
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  await page.getByRole('button', { name: 'Save and Publish' }).click();
  await expect(page).toHaveURL(/\/wadmin\/images$/);
  const image = (await listAll(mcp, 'images')).find((i) => i.title === title)!;

  const pageId = await createPage(mcp, `${PREFIX}Page`);
  await addWidget(page, pageId, 'Image', { ImageNodeId: image.id });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: pageId });
  for (const base of [undefined, RENDERING]) {
    const host = await on('localhost', base);
    // The rendering-only host follows a publish within its poll.
    await expect.poll(async () => (await host.get(`/${slugOf(`${PREFIX}Page`)}`)).text(), { timeout: 20_000 })
      .toMatch(/alt="One plain colour" width="8" height="4"/);
    expect((await host.get(`/media/${hash}`)).status()).toBe(200);
    await host.dispose();
  }
  const corporate = await on('corporate.localhost');
  expect((await corporate.get(`/media/${hash}`)).status(), 'the other tenant').toBe(404);
  await corporate.dispose();

  // In use, then in the bin, then gone.
  const refused = await deleteBytes(page, hash);
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toContain('still used by one or more content items');
  await mcp.call('delete_content', { contentType: 'pages', id: pageId });
  await mcp.raw('delete_content', { contentType: 'images', id: image.id });
  expect((await (await deleteBytes(page, hash)).json()).error).toContain('recycle bin');
  await sweep(mcp, PREFIX, 'images');
  expect((await deleteBytes(page, hash)).status()).toBe(200);
  expect((await web.get(`/media/${hash}?gone`)).status()).toBe(404);
});

test('what is not an allowed image, or is too large, is refused with the reason', async ({ page }) => {
  await open(page, '/wadmin/images/create');
  const error = page.locator('[data-image-picker-error]');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  await choose(page, 'drawing.svg', 'image/svg+xml', Buffer.from(svg));
  await expect(error).toContainText('SVG images are not accepted');
  // Said to be a PNG; the bytes decide.
  await choose(page, 'notes.png', 'image/png', Buffer.from('only text'));
  await expect(error).toContainText('not a supported image');
  await choose(page, 'cut.png', 'image/png', randomPng().subarray(0, 12));
  await expect(error).toContainText('truncated or corrupt');
  await choose(page, 'huge.png', 'image/png', Buffer.concat([randomPng(), Buffer.alloc(10 * 1024 * 1024)]));
  await expect(error).toContainText('larger than the 10 MB upload limit');
  await expect(page.locator('#BlobHash')).toHaveValue('');
});

test('an anonymous visitor may not upload', async () => {
  const response = await web.post('/api/media/upload', {
    multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: randomPng() } }, maxRedirects: 0,
  });
  expect([302, 400, 401]).toContain(response.status());
});
