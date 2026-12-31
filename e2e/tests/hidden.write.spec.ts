import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addWidget, createItem, createPage, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { WEB } from '../support/sites';

// The Hidden flag: out of the public menu (with everything below a hidden page) and out of lists, still open by URL and id.
// Everything is titled "E2E Hidden …" and swept before and after.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Hidden ';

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

const text = async (path: string) => (await api.get(path)).text();
const hide = (contentType: string, id: string, isHidden = true) =>
  mcp.call('update_content', { contentType, id, fields: { isHidden } });

test('a hidden page leaves the menu with the pages below it, at once, and still opens', async ({ page }) => {
  const parent = await createPage(mcp, `${PREFIX}Parent`, true);
  await createPage(mcp, `${PREFIX}Child`, true, { parentNodeId: parent });
  const menuPage = await createPage(mcp, `${PREFIX}Menu`);
  await addWidget(page, menuPage, 'RouteNavigation', {});
  await mcp.call('publish_content', { contentType: 'pages', nodeId: menuPage });

  const links = ['href="/e2e-hidden-parent"', 'href="/e2e-hidden-parent/e2e-hidden-child"'];
  const menu = async () => {
    const html = await text('/e2e-hidden-menu');
    return links.map((link) => html.includes(link));
  };
  await expect.poll(menu).toEqual([true, true]);

  // Saved, not published: the flag belongs to the item, not to a version.
  await hide('pages', parent);
  await expect.poll(menu).toEqual([false, false]);
  expect((await api.get('/e2e-hidden-parent')).status()).toBe(200);
  expect((await api.get('/e2e-hidden-parent/e2e-hidden-child')).status()).toBe(200);

  await hide('pages', parent, false);
  await expect.poll(menu).toEqual([true, true]);
});

test('a hidden article leaves its list and still opens by its own link', async ({ page }) => {
  const list = await createItem(mcp, 'articlelists', { title: `${PREFIX}List`, slug: 'e2e-hidden-list' }, true);
  const article = (name: string) => createItem(mcp, 'articles',
    { title: PREFIX + name, slug: `e2e-hidden-${name.toLowerCase()}`, body: `<p>${name} body</p>`, authorName: 'E2E', articleListId: list }, true);
  await article('Shown');
  const secret = await article('Unlisted');
  const host = await createPage(mcp, `${PREFIX}Articles`);
  await addWidget(page, host, 'Article', { ArticleListId: list, MaxItems: 10 }, 'Main', { DisplayMode: 'List' });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: host });

  const listed = async () => {
    const html = await text('/e2e-hidden-articles');
    return [html.includes(`${PREFIX}Shown`), html.includes(`${PREFIX}Unlisted`)];
  };
  await expect.poll(listed).toEqual([true, true]);
  await hide('articles', secret);
  await expect.poll(listed).toEqual([true, false]);
  expect(await text('/e2e-hidden-articles/e2e-hidden-unlisted')).toContain('Unlisted body');
});

test('the Hidden checkbox says what it does', async ({ page }) => {
  const id = await createPage(mcp, `${PREFIX}Form`);
  await open(page, `/wadmin/pages/edit/${id}`);
  const box = page.locator('input[type="checkbox"][name$="IsHidden"]');
  const help = page.locator(`#${await box.getAttribute('aria-describedby')}`);
  await expect(help).toContainText('as soon as');
});
