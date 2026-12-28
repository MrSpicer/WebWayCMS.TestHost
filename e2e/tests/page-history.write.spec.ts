import { expect, test, type APIRequestContext } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addText, createPage, slugOf, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// Page history through its screens: what an entry shows, the preview of an old state, a revert (as drafts) and the version
// history of the page itself.
test.use({ storageState: ADMIN_STATE });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E History ';

let visitor: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  visitor = await on('localhost');
  mcp = await new McpClient(visitor).open();
  await sweep(mcp, PREFIX, 'pages');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages');
  await visitor.dispose();
});

test('an old state is compared, previewed and brought back as drafts; an entry can be deleted', async ({ page }) => {
  test.setTimeout(60_000);
  const title = `${PREFIX}Revert`;
  const id = await createPage(mcp, title);
  const { itemId } = await addText(page, id, 'first words');
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const { entries: [before] } = await mcp.call('list_page_history', { pageNodeId: id });
  await mcp.call('update_child', { childType: 'contentzoneitems', id: itemId, fields: { componentPropertiesJson: '{"Content":"<p>second words</p>"}' } });
  await addText(page, id, 'extra words');
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const live = async () => (await visitor.get(`/${slugOf(title)}`)).text();
  expect(await live()).toMatch(/second words[\s\S]*extra words/);

  // From the editor's menu to the list, then the entry.
  await open(page, `/wadmin/contentzones/page/${id}`);
  await page.getByTestId('page-zones-menu').click();
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/wadmin/contentzones/page/${id}/history$`));
  const row = page.locator('tbody tr', { has: page.locator(`a[href*="${before.id}"]`) });
  await expect(row).toContainText('Published');

  await row.getByRole('link', { name: 'Preview' }).click();
  const preview = await page.locator('iframe').first().getAttribute('src');
  const old = await page.request.get(preview!);
  expect(await old.text()).toContain('first words');
  expect(await old.text()).not.toMatch(/second words|extra words/);
  expect((await visitor.get(preview!, { maxRedirects: 0 })).status(), 'not for visitors').not.toBe(200);

  await page.getByRole('link', { name: 'Compare & revert' }).click();
  const compared = page.locator('main table');
  await expect(compared).toContainText('Changed');
  await expect(compared).toContainText('Added since');

  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Revert page to this entry' }).click();
  await expect(page.locator('.admin-flash .is-success')).toBeVisible();
  expect(await live(), 'only drafts changed').toMatch(/second words[\s\S]*extra words/);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  await expect.poll(live).toContain('first words');
  expect(await live()).not.toMatch(/second words|extra words/);

  // Deleting an entry keeps the page as it is.
  await open(page, `/wadmin/contentzones/page/${id}/history`);
  await row.getByRole('button', { name: 'Delete' }).click();
  await page.locator('#deleteModalConfirm').click();
  await expect(page.locator(`a[href*="${before.id}"]`)).toHaveCount(0);
  expect(await live()).toContain('first words');
});

test('an old version of a page is restored as a draft', async ({ page }) => {
  const title = `${PREFIX}Version`;
  const id = await createPage(mcp, title, true);
  await mcp.call('update_content', { contentType: 'pages', id, fields: { title: `${title} renamed` } });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });

  await open(page, '/wadmin/pages');
  await page.locator('tbody tr', { hasText: `${title} renamed` }).locator('[data-row-menu-trigger]').click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  const oldest = page.locator('tbody tr').last();
  await expect(oldest).toContainText('Archived');
  await oldest.getByRole('button', { name: 'Restore' }).click();
  await expect(page.locator('.admin-flash .is-success')).toBeVisible();
  expect((await mcp.call('get_content', { contentType: 'pages', id })).title).toBe(title);
  expect(await (await visitor.get(`/${slugOf(title)}`)).text(), 'still live').toContain(`${title} renamed`);
});
