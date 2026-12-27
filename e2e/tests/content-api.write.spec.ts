import { expect, request as playwrightRequest, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

import { createToken, signedInAs } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { GUID } from '../support/seed';

// The management API (/api/content) on a live host: the same work as through MCP, who may do it, and how it refuses.
// Everything is titled "E2E Api …" (slugs e2e-api-…) and swept before and after.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'default' });

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const ADMIN_TOKEN = process.env.MCP_APIKEY ?? '9d7437edbe9cd29b4b71f53a51b66378bc3b1808355a7e47';
const API = '/api/content';
const PREFIX = 'E2E Api ';
const run = Date.now().toString(36);
const ROLE = `E2E Api ${run}`;

let api: APIRequestContext;
let mcp: McpClient;
let member: Page;
let memberToken: string;

/** A context without cookies that sends `token`, to `host` when given. */
async function client(token?: string, host?: string): Promise<APIRequestContext> {
  return playwrightRequest.newContext({
    baseURL: BASE_URL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(host ? { Host: host } : {}) },
  });
}

async function json(response: APIResponse, status = 200): Promise<any> {
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

/** Asserts a problem document of `status` and returns its detail. */
async function problem(response: APIResponse, status: number): Promise<string> {
  expect(response.status(), await response.text()).toBe(status);
  expect(response.headers()['content-type']).toContain('application/problem+json');
  expect(response.headers()['cache-control']).toContain('no-store');
  return (await response.json()).detail;
}

async function sweep(): Promise<void> {
  for (const type of ['pages', 'contentblocks'])
    for (let found = true; found; ) {
      const { items } = await json(await api.get(`${API}/items/${type}?take=200`));
      const mine = items.filter((i: { title: string }) => i.title.startsWith(PREFIX));
      for (const item of mine) await api.delete(`${API}/items/${type}/${item.id}`);
      found = mine.length > 0;
    }
  const bin = await json(await api.get(`${API}/recycle-bin?take=200`));
  for (const entry of bin.items.filter((e: { title: string }) => e.title.startsWith(PREFIX)))
    await api.delete(`${API}/recycle-bin/${entry.entryId}`);
}

async function createBlock(title: string, content = '<p>one</p>'): Promise<string> {
  const created = await json(await api.post(`${API}/items/contentblocks`, { data: { title: PREFIX + title, content } }), 201);
  expect(created.id).toMatch(GUID);
  return created.id;
}

/** The page's Main zone, which its first widget makes: that widget is added as the zone editor adds one. */
async function zoneOf(pageId: string): Promise<string> {
  const context = await member.context().browser()!.newContext({ baseURL: BASE_URL, storageState: ADMIN_STATE });
  const page = await context.newPage();
  await open(page, '/wadmin');
  const added = await context.request.post('/api/contentzones/items', {
    headers: { RequestVerificationToken: (await page.locator('meta[name="csrf-token"]').getAttribute('content'))! },
    data: { componentName: 'RichText', parentPageNodeId: pageId, slotName: 'Main', componentPropertiesJson: '{"Content":"<p>first</p>"}' },
  });
  const { zoneId } = await json(added);
  await context.close();
  return zoneId;
}

async function rule(effect: 'Allow' | 'Deny', permission: string, on: Record<string, unknown> = {}): Promise<void> {
  await mcp.call('set_permission_rule', { role: ROLE, permission, effect, ...on });
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  api = await client(ADMIN_TOKEN);
  mcp = await new McpClient(api).open();
  await sweep();
  await mcp.call('create_role', { name: ROLE });
  for (const permission of ['admin.use', 'api.use', 'mcp.use']) await rule('Allow', permission);
  member = await signedInAs(browser, mcp, ROLE);
  memberToken = await createToken(member, 'member');
});

test.afterAll(async () => {
  await member?.context().close();
  await sweep();
  await api.dispose();
});

test('the same work through REST and through MCP gives the same item', async () => {
  // Each step in both, on an item of its own; the answers differ in shape, the stored content must not.
  const fields = (name: string) => ({ title: `${PREFIX}Twin ${name}`, content: '<p>one</p>' });
  const rest = await createBlock('Twin rest');
  const { nodeId: tool } = await mcp.call('create_content', { contentType: 'contentblocks', fields: fields('mcp') });

  await json(await api.patch(`${API}/items/contentblocks/${rest}`, { data: { content: '<p>two</p>' } }));
  await mcp.call('update_content', { contentType: 'contentblocks', id: tool, fields: { content: '<p>two</p>' } });
  await json(await api.post(`${API}/items/contentblocks/${rest}/publish`));
  await mcp.call('publish_content', { contentType: 'contentblocks', nodeId: tool });
  await json(await api.post(`${API}/items/contentblocks/${rest}/variants`, { data: { culture: 'fr-ca' } }), 201);
  await mcp.call('create_variant', { contentType: 'contentblocks', nodeId: tool, culture: 'fr-ca' });
  await json(await api.patch(`${API}/items/contentblocks/${rest}?culture=fr-ca`, { data: { content: '<p>deux</p>' } }));
  await mcp.call('update_content', { contentType: 'contentblocks', id: tool, fields: { content: '<p>deux</p>' }, culture: 'fr-ca' });

  // The state and the history, read by each through the other.
  const state = async (id: string) => json(await api.get(`${API}/items/contentblocks/${id}/state`));
  const shape = (s: any) => ({ ...s, variants: s.variants.map(({ culture, segment, isPublished, hasUnpublishedChanges }: any) => ({ culture, segment, isPublished, hasUnpublishedChanges })) });
  expect(shape(await state(rest))).toEqual(shape(await state(tool)));
  for (const culture of ['', 'fr-ca']) {
    const read = async (id: string) => (await json(await api.get(`${API}/items/contentblocks/${id}?culture=${culture}`))).content;
    expect(await read(rest)).toBe(await read(tool));
    expect((await mcp.call('get_content', { contentType: 'contentblocks', id: rest, ...(culture ? { culture } : {}) })).content).toBe(await read(rest));
  }

  // The first version comes back, in both.
  const first = async (id: string) =>
    (await json(await api.get(`${API}/items/contentblocks/${id}/versions`))).versions.find((v: { versionNumber: number }) => v.versionNumber === 0).versionId;
  const restored = await json(await api.post(`${API}/items/contentblocks/versions/${await first(rest)}/restore`));
  expect(restored.id).toBe(rest);
  await mcp.call('restore_version', { contentType: 'contentblocks', versionId: await first(tool) });
  for (const id of [rest, tool]) expect((await json(await api.get(`${API}/items/contentblocks/${id}`))).content).toBe('<p>one</p>');

  // Deleted to the bin, then for good.
  expect(await json(await api.delete(`${API}/items/contentblocks/${rest}`))).toEqual({ deleted: true, deletedDescendants: 0 });
  await mcp.call('delete_content', { contentType: 'contentblocks', id: tool });
  const bin = (await json(await api.get(`${API}/recycle-bin?type=contentblocks&take=200`))).items;
  const entries = bin.filter((e: { title: string }) => e.title.startsWith(`${PREFIX}Twin`));
  expect(entries).toHaveLength(2);
  await json(await api.post(`${API}/recycle-bin/${entries[0].entryId}/restore`));
  const again = (await json(await api.get(`${API}/items/contentblocks?take=200`))).items.filter((i: { title: string }) => i.title.startsWith(`${PREFIX}Twin`));
  expect(again).toHaveLength(1);
  await json(await api.delete(`${API}/recycle-bin/${entries[1].entryId}`));
  expect((await mcp.call('list_deleted_content', { take: 200 })).items.filter((e: { title: string }) => e.title.startsWith(`${PREFIX}Twin`))).toHaveLength(0);
});

test('a page takes children, which move; the widgets of a zone take an order', async () => {
  const page = async (title: string, slug: string, parent?: string) =>
    (await json(await api.post(parent ? `${API}/items/pages/${parent}/children/pages` : `${API}/items/pages`, {
      data: { title: PREFIX + title, slug, controllerName: 'GenericPage' },
    }), 201)).id as string;
  const parent = await page('Parent', 'e2e-api-parent');
  const other = await page('Other', 'e2e-api-other');
  const a = await page('A', 'a', parent);
  const b = await page('B', 'b', parent);
  const children = async (id: string) =>
    (await json(await api.get(`${API}/items/pages/${id}/children/pages`))).map((c: { id: string }) => c.id);
  expect((await children(parent)).sort()).toEqual([a, b].sort());

  await json(await api.post(`${API}/items/pages/${a}/move`, { data: { parentType: 'pages', parentId: other } }));
  expect(await children(parent)).toEqual([b]);
  expect(await children(other)).toEqual([a]);

  // Pages have no order of their own; a zone's widgets do.
  await problem(await api.put(`${API}/items/pages/${parent}/children/pages/order`, { data: { orderedIds: [b] } }), 400);
  const zone = await zoneOf(parent);
  const items = `${API}/items/contentzones/${zone}/children/contentzoneitems`;
  const add = async (text: string) =>
    (await json(await api.post(items, { data: { componentName: 'RichText', componentPropertiesJson: JSON.stringify({ Content: text }), isActive: true } }), 201)).id;
  const [second, third] = [await add('second'), await add('third')];

  const order = async () => (await json(await api.get(items))).map((c: { id: string }) => c.id);
  const [first, ...rest] = await order();
  expect(rest).toEqual([second, third]);
  const ordered = await api.put(`${items}/order`, { data: { orderedIds: [third, first, second] } });
  expect(ordered.status(), await ordered.text()).toBe(204);
  expect(await order()).toEqual([third, first, second]);
});

test("a write without a culture changes the default language, whatever the admin's language cookie says", async ({ page }) => {
  const id = await createBlock('Cookie');
  await json(await api.post(`${API}/items/contentblocks/${id}/variants`, { data: { culture: 'fr-ca' } }), 201);
  await open(page, '/wadmin');
  await page.context().addCookies([{ name: 'wwc_admin_culture', value: 'fr-ca', url: BASE_URL }]);
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');

  const saved = await page.request.patch(`${API}/items/contentblocks/${id}`, {
    headers: { RequestVerificationToken: token! },
    data: { content: '<p>default</p>' },
  });

  expect(saved.status(), await saved.text()).toBe(200);
  expect((await json(await api.get(`${API}/items/contentblocks/${id}`))).content).toBe('<p>default</p>');
  expect((await json(await api.get(`${API}/items/contentblocks/${id}?culture=fr-ca`))).content).toBe('<p>one</p>');
  expect(await problem(await api.get(`${API}/items/contentblocks/${id}?culture=xx`), 400)).toContain('xx');
});

test('a limited user sees and counts only what they may view, by token and by cookie', async () => {
  const shown = await createBlock('Shown');
  const hidden = await createBlock('Hidden');
  await rule('Allow', 'content.view', { nodeId: shown });
  const byToken = await client(memberToken);

  for (const caller of [byToken, member.request]) {
    const list = await json(await caller.get(`${API}/items/contentblocks?take=200`));
    // What Everyone may view (the published seeds) is listed too, but nothing else, and the total does not tell.
    const mine = list.items.filter((i: { title: string }) => i.title.startsWith(PREFIX));
    expect(mine.map((i: { id: string }) => i.id)).toEqual([shown]);
    // Again when they differ: another spec may publish a block between the two, but a hidden one would always count.
    await expect(async () => {
      const { items, total } = await json(await caller.get(`${API}/items/contentblocks?take=200`));
      expect(total).toBe(items.length);
    }).toPass({ timeout: 10_000 });
    await json(await caller.get(`${API}/items/contentblocks/${shown}`));
    await problem(await caller.get(`${API}/items/contentblocks/${hidden}`), 404);
  }
  await problem(await byToken.patch(`${API}/items/contentblocks/${shown}`, { data: { title: 'x' } }), 403);
  await byToken.dispose();
});

test('a rule on one zone lets a user add widgets there and nowhere else, by REST and by MCP', async () => {
  const page = async (title: string, slug: string) =>
    (await json(await api.post(`${API}/items/pages`, { data: { title: PREFIX + title, slug, controllerName: 'GenericPage' } }), 201)).id;
  const open1 = await zoneOf(await page('Zone open', 'e2e-api-zone-open'));
  const closed = await zoneOf(await page('Zone closed', 'e2e-api-zone-closed'));
  for (const permission of ['content.view', 'content.create', 'content.edit']) await rule('Allow', permission, { nodeId: open1 });

  const byToken = await client(memberToken);
  const tools = await new McpClient(byToken, memberToken).open();
  const widget = { componentName: 'RichText', componentPropertiesJson: '{"Content":"<p>added</p>"}', isActive: true };
  const add = (zone: string) => byToken.post(`${API}/items/contentzones/${zone}/children/contentzoneitems`, { data: widget });
  const addByMcp = (zone: string) =>
    tools.raw('create_child', { parentType: 'contentzones', parentKey: zone, childType: 'contentzoneitems', fields: widget });

  await json(await add(open1), 201);
  expect(await addByMcp(open1)).toMatchObject({ isError: false });
  expect([403, 404]).toContain((await add(closed)).status());
  expect((await addByMcp(closed)).isError).toBe(true);

  await rule('Deny', 'content.create', { nodeId: open1 });
  await problem(await add(open1), 403);
  expect((await addByMcp(open1)).isError).toBe(true);
  await byToken.dispose();
});

test("a limited token sent with an admin's cookie keeps the token's limits", async ({ page }) => {
  const id = await createBlock('Limits');
  const readOnly = await createToken(page, `${PREFIX}read only ${run}`, { readOnly: true });
  const headers = { Authorization: `Bearer ${readOnly}` };

  await json(await page.request.get(`${API}/items/contentblocks/${id}`, { headers }));
  await problem(await page.request.patch(`${API}/items/contentblocks/${id}`, { headers, data: { content: 'x' } }), 403);
  // A token that is not one does not fall back to the cookie.
  await problem(await page.request.get(`${API}/types`, { headers: { Authorization: 'Bearer nonsense' } }), 401);
});

test('a cookie write needs the antiforgery header, and no sign-in is a 401 rather than a redirect', async ({ page }) => {
  const id = await createBlock('Forged');
  expect(await problem(await page.request.post(`${API}/items/contentblocks/${id}/publish`), 400)).toContain('antiforgery');
  expect((await json(await api.get(`${API}/items/contentblocks/${id}/state`))).isPublished).toBe(false);

  const nobody = await client();
  const refused = await nobody.get(`${API}/types`, { maxRedirects: 0 });
  await problem(refused, 401);
  expect(refused.headers()['www-authenticate']).toContain('Bearer');
  await nobody.dispose();
});

test('tokens are refused while the switch is off, on another site and on a public name', async ({ page }) => {
  const second = await createToken(page, `${PREFIX}second ${run}`, { site: 'Second Site' });
  const there = await client(second, 'admin.second.localhost');
  const here = await client(second);
  const publicName = await client(ADMIN_TOKEN, 'second.localhost');
  await json(await there.get(`${API}/types`));
  await problem(await here.get(`${API}/types`), 403);
  expect((await publicName.get(`${API}/types`)).status()).toBe(404);

  const secondSite = (await mcp.call('list_sites', {})).find((s: { name: string }) => s.name === 'Second Site');
  try {
    await mcp.call('set_site_setting', { scopeId: secondSite.id, key: 'ContentApi:Enabled', value: 'false' });
    await expect.poll(async () => (await there.get(`${API}/types`)).status()).toBe(403);
    expect(await problem(await there.get(`${API}/types`), 403)).toContain('ContentApi:Enabled');
    await json(await api.get(`${API}/types`));
  } finally {
    await mcp.call('set_site_setting', { scopeId: secondSite.id, key: 'ContentApi:Enabled', value: '' });
  }
  await Promise.all([there.dispose(), here.dispose(), publicName.dispose()]);
});

test('the second of two edits with the same If-Match is a 412', async () => {
  const id = await createBlock('Etag');
  const read = await api.get(`${API}/items/contentblocks/${id}`);
  const etag = read.headers().etag;
  expect(etag).toMatch(/^(W\/)?"\d+"$/);
  const edit = (content: string) => api.patch(`${API}/items/contentblocks/${id}`, { headers: { 'If-Match': etag }, data: { content } });

  const first = await edit('<p>first</p>');
  await json(first);
  expect(first.headers().etag).not.toBe(etag);
  await problem(await edit('<p>second</p>'), 412);
  expect((await json(await api.get(`${API}/items/contentblocks/${id}`))).content).toBe('<p>first</p>');
  await problem(await api.post(`${API}/items/contentblocks/${id}/publish`, { headers: { 'If-Match': etag } }), 400);
});

test('an open editor is told that the change came through the API', async ({ page }) => {
  const id = await createBlock('Watched');
  await open(page, `/wadmin/contentblocks/edit/${id}`);
  await page.waitForTimeout(1000);
  await json(await api.patch(`${API}/items/contentblocks/${id}`, { data: { content: '<p>elsewhere</p>' } }));
  await expect(page.getByText(/via the API/)).toBeVisible({ timeout: 45_000 });
});

test('the OpenAPI document needs the same rights and lists every endpoint', async () => {
  const document = await json(await api.get(`${API}/openapi.json`));
  expect(document.openapi).toMatch(/^3\.1/);
  const operations = Object.values(document.paths).flatMap((p) => Object.keys(p as object));
  expect(operations).toHaveLength(28);
  expect(document.paths['/api/content/types'].get.summary).toBeTruthy();
  expect(Object.keys(document.paths).every((p) => p.startsWith(API))).toBe(true);

  const nobody = await client();
  await problem(await nobody.get(`${API}/openapi.json`), 401);
  await nobody.dispose();
});
