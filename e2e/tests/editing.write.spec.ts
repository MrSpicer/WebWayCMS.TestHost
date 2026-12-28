import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { signedInAs, uniqueEmail } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { addText, createItem, createPage, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// Two people in the same place: who else is here, and whose save makes the open form stale. The stack's heartbeat is the
// default 15 seconds, and an open screen asks again when its tab becomes visible.
test.use({ storageState: ADMIN_STATE });

const PREFIX = 'E2E Editing ';
const BEAT = { timeout: 25_000 };

let web: APIRequestContext;
let mcp: McpClient;
let bob: Page;
const bobEmail = uniqueEmail();

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  web = await on('localhost');
  mcp = await new McpClient(web).open();
  await sweep(mcp, PREFIX, 'pages', 'contentblocks');
  bob = await signedInAs(browser, mcp, 'Editor', bobEmail);
});

test.afterAll(async () => {
  await bob.context().close();
  await sweep(mcp, PREFIX, 'pages', 'contentblocks');
  await web.dispose();
});

const notices = (page: Page) => page.locator('#editingAwareness');

test('both see each other; a save by one warns the other, whose own save is then refused until a reload', async ({ page }) => {
  test.setTimeout(120_000);
  const title = `${PREFIX}Block`;
  const id = await createItem(mcp, 'contentblocks', { title, content: '<p>x</p>' });
  await open(page, `/wadmin/contentblocks/edit/${id}`);
  await open(bob, `/wadmin/contentblocks/edit/${id}`);
  await expect(notices(bob)).toContainText('is also editing this', BEAT);
  await expect(notices(page)).toContainText(`${bobEmail} is also editing this`, BEAT);
  const editors = await mcp.call('list_active_editors', { nodeId: id });
  expect(JSON.stringify(editors)).toContain(bobEmail);

  // The list says so on the item's row.
  const list = await page.context().newPage();
  await open(list, '/wadmin/contentblocks');
  await expect(list.locator('tbody tr', { hasText: title }).locator('.admin-editing-tag')).toContainText('editing', BEAT);
  await list.close();

  await bob.locator('#Title').fill(`${title} by Bob`);
  await bob.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(bob).toHaveURL(/\/wadmin\/contentblocks$/);
  await expect(notices(page)).toContainText(`${bobEmail} saved this`, BEAT);
  await expect(notices(page)).toContainText('Reload before saving, or your save will be refused.');

  await page.locator('#Title').fill(`${title} by the admin`);
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page.locator('main')).toContainText(/changed|someone else|reload/i);
  expect((await mcp.call('get_content', { contentType: 'contentblocks', id })).title).toBe(`${title} by Bob`);

  await open(page, `/wadmin/contentblocks/edit/${id}`);
  await expect(page.locator('#Title')).toHaveValue(`${title} by Bob`);
  await mcp.call('update_content', { contentType: 'contentblocks', id, fields: { title: `${title} by a tool` } });
  await expect(notices(page)).toContainText('via MCP', BEAT);
  await notices(page).getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('#Title')).toHaveValue(`${title} by a tool`);
  await expect(notices(page).getByRole('button', { name: 'Reload' })).toHaveCount(0);
});

test('the zone editor tells of others on the page, and of a publish as news only', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await createPage(mcp, `${PREFIX}Page`);
  await addText(page, id, 'x');
  await open(page, `/wadmin/contentzones/page/${id}`);
  await open(bob, `/wadmin/pages/edit/${id}`);
  await expect(notices(page)).toContainText(`${bobEmail} has the edit form open on this page`, BEAT);
  await expect(notices(bob)).toContainText('has the page zone editor open', BEAT);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  await expect(notices(bob)).toContainText('published this', BEAT);
  await expect(notices(bob).getByRole('button', { name: 'Reload' })).toHaveCount(0);
});
