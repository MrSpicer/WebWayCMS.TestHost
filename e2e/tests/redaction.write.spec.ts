import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

// Redacting personal data on the Version history screen: the text leaves the item, its history, its route items and the
// page that visitors already have in the cache. The page is purged at the end.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';

test.use({ storageState: ADMIN_STATE });

test('redacts a page, its history, its route and its cached copy, and a later publish keeps it so', async ({ page }) => {
  const contexts: APIRequestContext[] = [];
  const visitor = async (baseURL: string) => {
    const context = await playwrightRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    contexts.push(context);
    return context;
  };
  const here = await visitor(BASE_URL);
  const rendered = await visitor(RENDERING_URL);
  const mcp = await new McpClient(here).open();
  const name = `Zelda${Date.now()}`;
  const slug = `e2e-${name.toLowerCase()}`;
  const newSlug = slug.replace(name.toLowerCase(), 'jane-q');
  const id = (await mcp.call('create_content', {
    contentType: 'pages', fields: { title: `E2E ${name}`, slug, controllerName: 'GenericPage' },
  })).nodeId as string;
  try {
    await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
    for (const context of [here, rendered])
      await expect.poll(async () => (await context.get(`/${slug}`)).status(), { timeout: 30_000 }).toBe(200);
    expect(await (await here.get(`/${slug}`)).text()).toContain(name);

    await open(page, `/wadmin/pages/versions/${id}`);
    await page.getByTestId('redaction-panel').locator('summary').click();
    await page.locator('#redact-search').fill(name.toUpperCase());
    await page.locator('#redact-replacement').fill('Jane Q.');
    page.once('dialog', (dialog) => dialog.accept());
    await Promise.all([page.waitForURL(/versions/), page.getByTestId('redact-submit').click()]);
    await expect(page.locator('.notification', { hasText: 'Redacted' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(name);

    for (const context of [here, rendered]) {
      await expect.poll(async () => (await context.get(`/${slug}`)).status(), { timeout: 30_000 }).toBe(404);
      const html = await (await context.get(`/${newSlug}`)).text();
      expect(html).toContain('Jane Q.');
      expect(html).not.toContain(name);
    }

    // Its route item was redacted with it, so publishing again writes nothing back.
    await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
    expect((await here.get(`/${slug}`)).status()).toBe(404);
    expect(await (await here.get(`/${newSlug}`)).text()).not.toContain(name);
    expect(JSON.stringify(await mcp.call('list_content', { contentType: 'routes', take: 200 }))).not.toContain(name.toLowerCase());
  } finally {
    await mcp.raw('delete_content', { contentType: 'pages', id });
    const entries = (await mcp.call('list_deleted_content', { contentType: 'pages', take: 200 })).items;
    for (const entry of entries.filter((e: { nodeId: string }) => e.nodeId === id))
      await mcp.raw('purge_deleted_content', { entryId: entry.entryId });
    await Promise.all(contexts.map((context) => context.dispose()));
  }
});
