import { expect, test, type APIRequestContext } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { addText, createItem, createPage, slugOf, sweep } from '../support/content';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// The content tools for children, versions and page history. The screens over the same operations: page-history.write,
// zone-editor.write, relations.write.
test.use({ storageState: ADMIN_STATE });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Tool ';

let web: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  web = await on('localhost');
  mcp = await new McpClient(web).open();
  await sweep(mcp, PREFIX, 'pages', 'articlelists', 'contentblocks');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages', 'articlelists', 'contentblocks');
  await web.dispose();
});

const status = async (path: string) => (await web.get(path)).status();

test('the content types, and what the registry says of a page type and a widget', async () => {
  const types = await mcp.call('list_content_types', {});
  const byKey = Object.fromEntries(types.map((t: { contentType: string }) => [t.contentType, t]));
  expect(byKey.articlelists).toMatchObject({ supportsPublishing: true, childTypes: ['articles'], hasAdminHandler: true });
  expect(byKey.cmsroutes.isContentType).toBe(false);
  expect(byKey.faqs, 'a type of the host').toBeTruthy();

  const properties = async (contentType: string, name: string) =>
    (await mcp.call('get_registry_properties', { contentType, name })).properties.map((p: { name: string }) => p.name);
  expect(await properties('pages', 'ConfiguredPage')).toEqual(expect.arrayContaining(['Heading', 'SeoTitle', 'PageLayoutNodeId']));
  expect(await properties('contentzones', 'RichText')).toContain('Content');

  // No shipped type has a second list; asking for one says so.
  const none = await mcp.raw('list_secondary_content', { contentType: 'articles', key: 'x' });
  expect(none.isError).toBe(true);
  expect(none.text).toContain('exposes no secondary lists');
});

test('children are listed, moved between parents and put in order', async ({ page }) => {
  const [first, second] = [await createItem(mcp, 'articlelists', { title: `${PREFIX}List A` }), await createItem(mcp, 'articlelists', { title: `${PREFIX}List B` })];
  const { nodeId: article } = await mcp.call('create_content', {
    contentType: 'articles', fields: { title: `${PREFIX}Article`, slug: 'e2e-tool-article', body: '<p>x</p>', authorName: 'A Tool', articleListId: first },
  });
  const articles = async (parentKey: string) =>
    (await mcp.call('list_children', { parentType: 'articlelists', parentKey, childType: 'articles' })).map((c: { id: string }) => c.id);
  expect(await articles(first)).toEqual([article]);
  await mcp.call('move_child', { parentType: 'articlelists', targetParentKey: second, childType: 'articles', childId: article });
  expect(await articles(first)).toEqual([]);
  expect(await articles(second)).toEqual([article]);

  const pageId = await createPage(mcp, `${PREFIX}Order`);
  const { itemId: a, zoneId } = await addText(page, pageId, 'a');
  const { itemId: b } = await addText(page, pageId, 'b');
  const { itemId: c } = await addText(page, pageId, 'c');
  await mcp.call('reorder_children', { parentType: 'contentzones', parentKey: zoneId, childType: 'contentzoneitems', orderedIds: [c, a, b] });
  const order = async () =>
    (await mcp.call('list_children', { parentType: 'contentzones', parentKey: zoneId, childType: 'contentzoneitems' })).map((i: { id: string }) => i.id);
  expect(await order()).toEqual([c, a, b]);
  // Items left out keep their place; an id of another parent refuses the whole request.
  await mcp.call('reorder_children', { parentType: 'contentzones', parentKey: zoneId, childType: 'contentzoneitems', orderedIds: [b, a] });
  expect(await order()).toEqual([c, b, a]);
  const foreign = await mcp.raw('reorder_children', { parentType: 'contentzones', parentKey: zoneId, childType: 'contentzoneitems', orderedIds: [a, article] });
  expect(foreign.isError, foreign.text).toBe(true);
  expect(await order()).toEqual([c, b, a]);
});

test('old versions of an item and of a child are read, restored and deleted; the newest is never deleted', async ({ page }) => {
  const id = await createItem(mcp, 'contentblocks', { title: `${PREFIX}Block 1`, content: '<p>one</p>' });
  for (const n of [2, 3]) await mcp.call('update_content', { contentType: 'contentblocks', id, fields: { title: `${PREFIX}Block ${n}` } });
  const versions = async () => (await mcp.call('list_versions', { contentType: 'contentblocks', nodeId: id })).versions;
  const [newest, middle, oldest] = await versions();
  expect(newest.isLatest).toBe(true);
  expect((await mcp.call('get_version', { contentType: 'contentblocks', versionId: oldest.id })).title).toBe(`${PREFIX}Block 1`);
  await mcp.call('delete_version', { contentType: 'contentblocks', versionId: middle.id });
  expect((await versions()).map((v: { id: string }) => v.id)).toEqual([newest.id, oldest.id]);
  expect((await mcp.raw('delete_version', { contentType: 'contentblocks', versionId: newest.id })).text).toContain('false');
  expect(await versions()).toHaveLength(2);

  const pageId = await createPage(mcp, `${PREFIX}Child versions`);
  const { itemId } = await addText(page, pageId, 'one');
  const child = { childType: 'contentzoneitems' };
  for (const text of ['two', 'three'])
    await mcp.call('update_child', { ...child, id: itemId, fields: { componentPropertiesJson: `{"Content":"<p>${text}</p>"}` } });
  const childVersions = async () => (await mcp.call('list_child_versions', { ...child, nodeId: itemId })).versions;
  const before = await childVersions();
  const one = before[before.length - 1];
  expect(JSON.stringify(await mcp.call('get_child_version', { ...child, versionId: one.id }))).toContain('one');
  await mcp.call('restore_child_version', { ...child, versionId: one.id });
  expect(JSON.stringify(await mcp.call('get_child', { ...child, id: itemId }))).toContain('one');
  // Every version of a widget belongs to an entry of its page's history, which keeps it.
  const kept = await mcp.raw('delete_child_version', { ...child, versionId: one.id });
  expect(kept.text).toMatch(/history/i);
  expect((await childVersions()).length).toBe(before.length + 1);
});

test('unpublishing takes a page down and keeps its draft', async () => {
  const title = `${PREFIX}Offline`;
  const nodeId = await createPage(mcp, title, true);
  await mcp.call('update_content', { contentType: 'pages', id: nodeId, fields: { title: `${title} next` } });
  expect(await status(`/${slugOf(title)}`)).toBe(200);
  await mcp.call('unpublish_content', { contentType: 'pages', nodeId });
  await expect.poll(() => status(`/${slugOf(title)}`)).toBe(404);
  expect((await mcp.call('get_content', { contentType: 'pages', id: nodeId })).title).toBe(`${title} next`);
});

test('a page goes back to an entry of its history, unless it changed since it was compared', async ({ page }) => {
  const pageId = await createPage(mcp, `${PREFIX}History`);
  const { itemId } = await addText(page, pageId, 'before');
  const { entries: [entry] } = await mcp.call('list_page_history', { pageNodeId: pageId });
  const write = (text: string) => mcp.call('update_child', { childType: 'contentzoneitems', id: itemId, fields: { componentPropertiesJson: `{"Content":"<p>${text}</p>"}` } });
  const compare = async () => (await mcp.call('get_page_history_entry', { pageNodeId: pageId, entryId: entry.id, compareWithCurrent: true })).stateToken;
  await write('after');
  const stale = await compare();
  expect(stale).toBeTruthy();
  await write('after that');
  const refused = await mcp.raw('revert_page_to_entry', { pageNodeId: pageId, entryId: entry.id, stateToken: stale });
  expect(refused.isError || refused.text.includes('"success":false'), refused.text).toBe(true);
  await mcp.call('revert_page_to_entry', { pageNodeId: pageId, entryId: entry.id, stateToken: await compare() });
  expect(JSON.stringify(await mcp.call('get_child', { childType: 'contentzoneitems', id: itemId }))).toContain('before');

  await mcp.call('delete_page_history_entry', { pageNodeId: pageId, entryId: entry.id });
  const { entries } = await mcp.call('list_page_history', { pageNodeId: pageId });
  expect(entries.map((e: { id: string }) => e.id)).not.toContain(entry.id);
});
