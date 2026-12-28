import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addText, addWidget, createPage, slugOf, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// The zone editor with a real pointer and the keyboard: widgets move within a zone, between zones and into nested zones,
// and every move is a draft until the page publishes.
test.use({ storageState: ADMIN_STATE, viewport: { width: 1280, height: 1400 } });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Zone ';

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

const item = (page: Page, id: string) => page.locator(`.zone-object-edit[data-item-id="${id}"]`);
const handle = (page: Page, id: string) => item(page, id).locator(':scope > .zone-object-toolbar > .zone-drag-handle');
const zoneOf = (scope: Page | Locator, name: string) => scope.locator(`.content-zone-edit[data-zone-name="${name}"]`);
const idsIn = (zone: Locator) =>
  zone.locator(':scope > .zone-object-edit').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.itemId));
const editor = (page: Page, pageId: string) => open(page, `/wadmin/contentzones/page/${pageId}`);

/** Drags an item by its handle to a point of `target`: near its top or bottom edge, or its middle. */
async function drag(page: Page, id: string, target: Locator, at: 'top' | 'bottom' | 'middle', drop = true): Promise<void> {
  const from = (await handle(page, id).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 3 });
  // Measured after the drag started: the item is hidden and a placeholder stands in for it.
  const to = (await target.boundingBox())!;
  const y = at === 'top' ? to.y + 4 : at === 'bottom' ? to.y + to.height - 4 : to.y + to.height / 2;
  await page.mouse.move(to.x + to.width / 2, y, { steps: 12 });
  if (drop) await dropAndReload(page);
}

/** A move is posted, then the editor reloads itself. */
async function dropAndReload(page: Page): Promise<void> {
  const [response] = await Promise.all([
    page.waitForResponse((r) => /\/api\/contentzones\/items\/[^/]+\/move$/.test(new URL(r.url()).pathname)),
    page.waitForEvent('load'),
    page.mouse.up(),
  ]);
  expect(response.status()).toBe(200);
}

test('a widget is dragged, or moved with the arrow keys, within its zone; visitors see it once published', async ({ page }) => {
  const title = `${PREFIX}Order`;
  const id = await createPage(mcp, title);
  const ids: string[] = [];
  for (const text of ['alpha', 'beta', 'gamma']) ids.push((await addText(page, id, text)).itemId);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const live = async () => (await (await visitor.get(`/${slugOf(title)}`)).text()).match(/alpha|beta|gamma/g);
  expect(await live()).toEqual(['alpha', 'beta', 'gamma']);

  await editor(page, id);
  await expect(page.getByTestId('page-zones-status')).toHaveText('Live, up to date');
  await drag(page, ids[2], item(page, ids[0]), 'top');
  expect(await idsIn(zoneOf(page, 'Main'))).toEqual([ids[2], ids[0], ids[1]]);
  await expect(page.getByTestId('page-zones-status')).toHaveText('Live, unpublished changes');
  expect(await live(), 'still the published order').toEqual(['alpha', 'beta', 'gamma']);

  await handle(page, ids[2]).focus();
  await Promise.all([page.waitForEvent('load'), page.keyboard.press('ArrowDown')]);
  await expect.poll(() => idsIn(zoneOf(page, 'Main'))).toEqual([ids[0], ids[2], ids[1]]);
  await expect(handle(page, ids[2])).toBeFocused();

  // Escape in the middle of a drag leaves everything as it was.
  await drag(page, ids[0], item(page, ids[1]), 'bottom', false);
  await expect(page.locator('.zone-drag-ghost')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.zone-drag-ghost')).toHaveCount(0);
  expect(await idsIn(zoneOf(page, 'Main'))).toEqual([ids[0], ids[2], ids[1]]);

  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Publish', exact: true }).click()]);
  await expect.poll(live).toEqual(['alpha', 'gamma', 'beta']);
});

test('a widget moves into a nested zone, between nested zones and out, never into its own zone; a new view keeps the widgets', async ({ page }) => {
  const title = `${PREFIX}Nested`;
  const id = await createPage(mcp, title);
  const layout = (await addWidget(page, id, 'Layout', { ViewName: 'TwoColumnSidebar' })).itemId;
  const text = (await addText(page, id, 'traveller')).itemId;

  // A nested zone exists from its first widget on, which the Add Widget dialog gives it.
  await editor(page, id);
  for (const name of ['Main', 'Sidebar']) {
    await zoneOf(item(page, layout), name).locator('.zone-add-btn').click();
    const dialog = page.locator('.cz-add-modal.is-active');
    await dialog.locator('.component-selector').selectOption('FaqCount');
    await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', { name: 'Save', exact: true }).click()]);
    await expect(zoneOf(item(page, layout), name).locator('.zone-object-edit')).toHaveCount(1);
  }
  const nested = (name: string) => zoneOf(item(page, layout), name);

  await drag(page, text, nested('Main').locator('.zone-object-edit').first(), 'top');
  expect((await idsIn(nested('Main')))[0]).toBe(text);
  await drag(page, text, nested('Sidebar').locator('.zone-object-edit').first(), 'bottom');
  expect((await idsIn(nested('Sidebar')))[1]).toBe(text);
  expect(await idsIn(nested('Main'))).toHaveLength(1);

  // The layout widget itself: its own zones are hidden while it is dragged, and the server refuses them too.
  const ownZone = await nested('Main').locator(':scope > .zone-id-field').inputValue();
  const refused = await mcp.raw('move_child', { parentType: 'contentzones', targetParentKey: ownZone, childType: 'contentzoneitems', childId: layout, position: 0 });
  expect(refused.isError || refused.text.includes('"success":false'), refused.text).toBe(true);

  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const html = async () => (await visitor.get(`/${slugOf(title)}`)).text();
  expect(await html()).toContain('traveller');

  // Another view of the layout widget has other zones; the widgets come along.
  await editor(page, id);
  await item(page, layout).locator(':scope > .zone-object-toolbar > .zone-edit-item').click();
  const dialog = page.locator('.cz-add-modal.is-active');
  const view = dialog.locator('select[data-prop="ViewName"]');
  await expect(view).toHaveValue('TwoColumnSidebar');
  const other = (await view.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value))).find((v) => v && v !== 'TwoColumnSidebar')!;
  await view.selectOption(other);
  await Promise.all([page.waitForEvent('load'), dialog.getByRole('button', { name: 'Save', exact: true }).click()]);
  await expect(item(page, layout).locator('.zone-object-edit')).toHaveCount(3);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  expect(await html()).toContain('traveller');

  // And out again.
  await editor(page, id);
  await drag(page, text, item(page, layout), 'top');
  expect(await idsIn(zoneOf(page, 'Main').first())).toEqual([text, layout]);
});

test('a widget is added, edited, hidden from the site by a delete and brought back by Discard', async ({ page }) => {
  const title = `${PREFIX}Dialog`;
  const id = await createPage(mcp, title);
  const { itemId } = await addWidget(page, id, 'FaqCount', {});
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const live = async () => (await (await visitor.get(`/${slugOf(title)}`)).text()).includes('data-testid="faq-count"');
  // The footer of the magazine has no FaqCount, so the only one is the page's.
  expect(await live()).toBe(true);

  await editor(page, id);
  page.on('dialog', (dialog) => dialog.accept());
  await Promise.all([page.waitForEvent('load'), item(page, itemId).locator('.zone-delete-item').click()]);
  await expect(item(page, itemId)).toHaveCount(0);
  expect(await live(), 'live until the publish').toBe(true);

  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Discard changes' }).click()]);
  await expect(item(page, itemId)).toHaveCount(1);
  await Promise.all([page.waitForEvent('load'), item(page, itemId).locator('.zone-delete-item').click()]);
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Publish', exact: true }).click()]);
  await expect.poll(live).toBe(false);
});
