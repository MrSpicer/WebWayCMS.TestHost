import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';

import { signedInAs } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { addText, createItem, createPage, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { WEB } from '../support/sites';

// Rules on a parent decide what may be put under it, and the zone editor's API says when the rules refuse a write. The role
// here may do everything with pages and articles, except what a Deny on one parent takes away. Titled "E2E Parent …".
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Parent ';
const ROLE = `E2E Parent ${Date.now().toString(36)}`;
const TYPES = ['pages', 'articles', 'articlelists'];

let api: APIRequestContext;
let mcp: McpClient;
let member: Page;

const rule = (effect: 'Allow' | 'Deny', permission: string, on: Record<string, unknown> = {}) =>
  mcp.call('set_permission_rule', { role: ROLE, permission, effect, ...on });

/** Sends JSON as the member, from an admin page. */
async function send(method: 'POST' | 'PUT' | 'DELETE', url: string, data: unknown = {}): Promise<{ status: number; body: string }> {
  await open(member, '/wadmin');
  const token = await member.locator('meta[name="csrf-token"]').getAttribute('content');
  const response = await member.request.fetch(url, { method, headers: { RequestVerificationToken: token! }, data });
  return { status: response.status(), body: await response.text() };
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  api = await playwrightRequest.newContext({ baseURL: WEB, storageState: { cookies: [], origins: [] } });
  mcp = await new McpClient(api).open();
  await sweep(mcp, PREFIX, ...TYPES);
  await mcp.call('create_role', { name: ROLE });
  for (const permission of ['admin.use', 'api.use', 'content.view', 'content.create', 'content.edit',
    'content.move', 'content.delete', 'content.publish'])
    await rule('Allow', permission);
  member = await signedInAs(browser, mcp, ROLE);
});

test.afterAll(async () => {
  await member?.context().close();
  await sweep(mcp, PREFIX, ...TYPES);
  await mcp.raw('delete_role', { name: ROLE });
  await api.dispose();
});

test('a Create Deny on a list or page refuses a new item under it, and a move to it', async () => {
  const list = await createItem(mcp, 'articlelists', { title: `${PREFIX}Closed`, slug: 'e2e-parent-closed' });
  const openList = await createItem(mcp, 'articlelists', { title: `${PREFIX}Open`, slug: 'e2e-parent-open' });
  const closedPage = await createPage(mcp, `${PREFIX}Closed Page`);
  await rule('Deny', 'content.create', { nodeId: list });
  await rule('Deny', 'content.create', { nodeId: closedPage });

  const article = (name: string, articleListId: string) =>
    ({ title: PREFIX + name, slug: `e2e-parent-${name.toLowerCase()}`, body: '<p>x</p>', authorName: 'E2E', articleListId });
  const refused = await send('POST', '/api/content/items/articles', article('Refused', list));
  expect(refused.status, refused.body).toBe(403);
  expect(refused.body).not.toContain('api.use');
  const made = await send('POST', '/api/content/items/articles', article('Allowed', openList));
  expect(made.status, made.body).toBe(201);
  const { id } = JSON.parse(made.body);

  const moved = await send('POST', `/api/content/items/articles/${id}/move`, { parentType: 'articlelists', parentId: list });
  expect(moved.status, moved.body).toBe(403);
  expect((await mcp.call('get_content', { contentType: 'articles', id })).articleListId).toBe(openList);

  const page = await send('POST', '/api/content/items/pages',
    { title: `${PREFIX}Child`, slug: 'e2e-parent-child', controllerName: 'GenericPage', parentNodeId: closedPage });
  expect(page.status, page.body).toBe(403);
});

test('the zone editor answers 403 with the reason for each write the rules refuse', async ({ page }) => {
  const id = await createPage(mcp, `${PREFIX}Zone`);
  const first = await addText(page, id, 'first');
  const add = (slotName: string) => ({ componentName: 'RichText', parentPageNodeId: id, slotName, componentPropertiesJson: '{"Content":"<p>x</p>"}' });
  const { itemId, zoneId } = first;
  expect((await send('POST', '/api/contentzones/items', add('Main'))).status).toBe(200);

  await rule('Deny', 'content.create', { nodeId: zoneId });
  const added = await send('POST', '/api/contentzones/items', add('Main'));
  expect(added.status, added.body).toBe(403);
  expect(JSON.parse(added.body).error).toBeTruthy();

  await rule('Deny', 'content.edit', { nodeId: itemId });
  const edited = await send('POST', '/api/contentzones/items', { ...add('Main'), itemId, id: itemId, zoneId });
  expect(edited.status, edited.body).toBe(403);
  const removed = await send('DELETE', `/api/contentzones/items/${itemId}`);
  expect(removed.status, removed.body).toBe(403);
  await rule('Deny', 'content.move', { nodeId: itemId });
  const moved = await send('POST', `/api/contentzones/items/${itemId}/move`, { targetZoneId: zoneId, position: 1 });
  expect(moved.status, moved.body).toBe(403);

  await open(page, `/wadmin/contentzones/page/${id}`);
  await expect(page.locator('.zone-object-edit')).toHaveCount(2);
});
