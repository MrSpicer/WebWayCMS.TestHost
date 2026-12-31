import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addWidget, createItem, createPage, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { WEB } from '../support/sites';

// A List widget added to a page that already has a published translation with its own slug: its links work in that language
// from the default language's publish on. Titled "E2E Route …".
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Route ';
let api: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: WEB, storageState: { cookies: [], origins: [] } });
  mcp = await new McpClient(api).open();
  await sweep(mcp, PREFIX, 'pages', 'articles', 'articlelists');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages', 'articles', 'articlelists');
  await api.dispose();
});

test('publishing the default language gives the widget its links in the translated page too', async ({ page }) => {
  const list = await createItem(mcp, 'articlelists', { title: `${PREFIX}List`, slug: 'e2e-route-list' }, true);
  await createItem(mcp, 'articles',
    { title: `${PREFIX}Article`, slug: 'e2e-route-article', body: '<p>route body</p>', authorName: 'E2E', articleListId: list }, true);
  const id = await createPage(mcp, `${PREFIX}Page`, true);
  await mcp.call('create_variant', { contentType: 'pages', nodeId: id, culture: 'fr' });
  await mcp.call('update_content', { contentType: 'pages', id, culture: 'fr', fields: { title: `${PREFIX}Récit`, slug: 'e2e-route-recit' } });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id, culture: 'fr' });
  expect((await api.get('/fr/e2e-route-recit')).status()).toBe(200);

  const { itemId } = await addWidget(page, id, 'Article', { ArticleListId: list, MaxItems: 10 }, 'Main', { DisplayMode: 'List' });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });

  const detail = '/fr/e2e-route-recit/e2e-route-article';
  await expect.poll(async () => (await api.get('/fr/e2e-route-recit')).text()).toContain(`href="${detail}"`);
  expect(await (await api.get(detail)).text()).toContain('route body');
  expect(await (await api.get('/e2e-route-page/e2e-route-article')).text()).toContain('route body');

  // Removed with the widget.
  await open(page, `/wadmin/contentzones/page/${id}`);
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  expect((await page.request.delete(`/api/contentzones/items/${itemId}`, { headers: { RequestVerificationToken: token! } })).ok()).toBe(true);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  await expect.poll(async () => (await api.get(detail)).status()).toBe(404);
  expect((await api.get('/fr/e2e-route-recit')).status()).toBe(200);
});
