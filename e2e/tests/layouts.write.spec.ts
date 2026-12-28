import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { GUID } from '../support/seed';
import { RENDERING, WEB } from '../support/sites';

// Writes to page layouts: a layout zone edit is a draft until the layout publishes (on both hosts), discard returns it
// to what is live, a layout in use can't be deleted, and a page's layout change waits for the page's publish.
// Everything it adds is "E2E Layout …" (a prefix no other spec's sweep matches) and swept before and after, so the suite stays re-runnable on one stack.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Layout ';
const SWITCH_SLUG = 'e2e-layout-switch';

let mcp: McpClient;

async function layoutId(page: Page, title: string): Promise<string> {
  await open(page, '/wadmin/pagelayouts');
  const href = await page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) }).getAttribute('href');
  const id = href?.split('/').pop() ?? '';
  expect(id, `node id of page layout '${title}'`).toMatch(GUID);
  return id;
}

/** The Feature layout's Banner zone id, from its editor. */
async function bannerZoneId(page: Page, feature: string): Promise<string> {
  await open(page, `/wadmin/contentzones/layout/${feature}`);
  // The zone id rides on its items (the seeded RichText).
  const id = await page.locator('.content-zone-edit[data-zone-name="Banner"] .zone-object-edit').first().getAttribute('data-zone-id');
  expect(id, 'Banner zone id').toMatch(GUID);
  return id!;
}

/** Removes every "E2E Layout …" widget from Feature's Banner, publishes Feature when it had any, and deletes the "E2E Layout …" page. */
async function sweep(page: Page): Promise<void> {
  const feature = await layoutId(page, 'Feature');
  await open(page, `/wadmin/contentzones/layout/${feature}`);
  const items = page.locator('.zone-object-edit', { hasText: PREFIX });
  const ids = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')!));
  for (const id of ids) await mcp.call('delete_child', { childType: 'contentzoneitems', id });
  await open(page, `/wadmin/contentzones/layout/${feature}`);
  if (ids.length > 0 || (await page.getByRole('button', { name: 'Discard changes' }).count()) > 0)
    await mcp.call('publish_content', { contentType: 'pagelayouts', nodeId: feature });

  const pages = (await mcp.call('list_content', { contentType: 'pages' })).items;
  for (const p of pages.filter((x: { title: string }) => x.title.startsWith(PREFIX)))
    await mcp.call('delete_content', { contentType: 'pages', id: p.id });
}

let api: APIRequestContext;

test.beforeAll(async ({ browser }) => {
  api = await playwrightRequest.newContext({ baseURL: WEB });
  mcp = await new McpClient(api).open();
  const context = await browser.newContext({ storageState: ADMIN_STATE });
  await sweep(await context.newPage());
  await context.close();
});

test.afterAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: ADMIN_STATE });
  await sweep(await context.newPage());
  await context.close();
  await api.dispose();
});

test('a layout zone edit is a draft until the layout publishes, then live on both hosts', async ({ page, browser }) => {
  const feature = await layoutId(page, 'Feature');
  const zoneId = await bannerZoneId(page, feature);
  await mcp.call('create_content', {
    contentType: 'contentzoneitems',
    fields: { componentName: 'RichText', componentPropertiesJson: JSON.stringify({ Content: `<p>${PREFIX}layout draft</p>` }), isActive: true, contentZoneNodeId: zoneId },
  });

  // Visitors (a fresh, anonymous context) still see the live layout; the layout preview shows the draft.
  const anonymous = await browser.newContext();
  const visitor = await anonymous.newPage();
  await open(visitor, '/winter-crossing');
  await expect(visitor.getByTestId('feature-banner')).not.toContainText(`${PREFIX}layout draft`);
  await open(page, `/_preview/${feature}`);
  await expect(page.getByTestId('feature-banner')).toContainText(`${PREFIX}layout draft`);
  await open(page, '/wadmin/pagelayouts');
  await expect(page.locator('tbody tr', { hasText: 'Feature' })).toContainText(/pending/i);

  // Publish from the layout's editor.
  await open(page, `/wadmin/contentzones/layout/${feature}`);
  await Promise.all([page.waitForURL(/\/wadmin\//), page.getByRole('button', { name: 'Publish', exact: true }).click()]);
  await expect(page.locator('.notification.is-danger')).toHaveCount(0);

  await open(visitor, '/winter-crossing');
  await expect(visitor.getByTestId('feature-banner')).toContainText(`${PREFIX}layout draft`);
  await anonymous.close();

  // The rendering-only host sees the publish within its generation poll (5 s by default).
  const rendering = await playwrightRequest.newContext({ baseURL: RENDERING });
  await expect.poll(async () => (await (await rendering.get('/winter-crossing')).text()).includes(`${PREFIX}layout draft`), { timeout: 20_000 }).toBe(true);
  await rendering.dispose();
});

test('Discard changes returns the layout\'s zones to what is live', async ({ page }) => {
  const feature = await layoutId(page, 'Feature');
  await open(page, `/wadmin/contentzones/layout/${feature}`);
  const itemId = await page.locator('.zone-object-edit', { hasText: `${PREFIX}layout draft` }).getAttribute('data-item-id');
  expect(itemId).toMatch(GUID);
  await mcp.call('update_child', {
    childType: 'contentzoneitems', id: itemId,
    fields: { componentPropertiesJson: JSON.stringify({ Content: `<p>${PREFIX}layout edited</p>` }) },
  });
  await open(page, `/_preview/${feature}`);
  await expect(page.getByTestId('feature-banner')).toContainText(`${PREFIX}layout edited`);

  await open(page, `/wadmin/contentzones/layout/${feature}`);
  page.once('dialog', (dialog) => dialog.accept());
  await Promise.all([page.waitForURL(new RegExp(`/wadmin/contentzones/layout/${feature}$`)), page.getByRole('button', { name: 'Discard changes' }).click()]);
  await expect(page.locator('.notification.is-danger')).toHaveCount(0);

  await open(page, `/_preview/${feature}`);
  await expect(page.getByTestId('feature-banner')).toContainText(`${PREFIX}layout draft`);
  await expect(page.getByTestId('feature-banner')).not.toContainText(`${PREFIX}layout edited`);

  // Both changes are in the layout's history.
  await open(page, `/wadmin/contentzones/page/${feature}/history`);
  await expect(page.locator('body')).toContainText('Layout history');
  await expect(page.locator('body')).toContainText('Discarded unpublished changes');
});

test('a layout that is the site default, or that a page picks, can\'t be deleted', async ({ page }) => {
  for (const [title, message] of [
    ['Default', "site's default page layout"],
    ['Feature', 'is used by'],
  ]) {
    await open(page, '/wadmin/pagelayouts');
    await page.locator(`[data-delete-trigger][data-delete-name="${title}"]`).evaluate((el: HTMLElement) => el.click());
    await Promise.all([page.waitForURL(/\/wadmin\//), page.locator('#deleteModalConfirm').click()]);
    await expect(page.locator('.notification.is-danger')).toContainText(message);
    await open(page, '/wadmin/pagelayouts');
    await expect(page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) })).toHaveCount(1);
  }
});

test('a page\'s layout change is a draft until the page publishes', async ({ page, browser }) => {
  const feature = await layoutId(page, 'Feature');
  const created = await mcp.call('create_content', {
    contentType: 'pages',
    fields: { title: `${PREFIX}Layout Switch`, slug: SWITCH_SLUG, controllerName: 'GenericPage', viewName: 'Default' },
  });
  const nodeId = created.nodeId as string;
  await mcp.call('publish_content', { contentType: 'pages', nodeId });

  const anonymous = await browser.newContext();
  const visitor = await anonymous.newPage();
  await open(visitor, `/${SWITCH_SLUG}`);
  await expect(visitor.getByTestId('layout-feature')).toHaveCount(0);

  await mcp.call('update_content', { contentType: 'pages', id: nodeId, fields: { configurationJson: JSON.stringify({ PageLayoutNodeId: feature }) } });
  await open(visitor, `/${SWITCH_SLUG}`);
  await expect(visitor.getByTestId('layout-feature'), 'still the live layout before publish').toHaveCount(0);
  await open(page, `/_preview/${nodeId}`);
  await expect(page.getByTestId('layout-feature'), 'the preview renders the draft choice').toHaveCount(1);

  await mcp.call('publish_content', { contentType: 'pages', nodeId });
  await open(visitor, `/${SWITCH_SLUG}`);
  await expect(visitor.getByTestId('layout-feature')).toHaveCount(1);
  await anonymous.close();
});
