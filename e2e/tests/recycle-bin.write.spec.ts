import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import { confirm, login, register, uniqueEmail } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';
import { GUID } from '../support/seed';

// The recycle bin: a delete moves content there, a restore brings it back as unpublished drafts, a purge deletes it for
// good. Everything this spec makes is titled "E2E Bin …" (slugs e2e-bin-…) and swept, live or binned, before and after,
// so the suite stays re-runnable on the same stack. It never empties the bin (recycle-bin.exclusive.spec.ts does): other
// write specs run alongside it.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Bin ';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const BIN = '/wadmin/recycle-bin';

let api: APIRequestContext;
let mcp: McpClient;

interface Entry {
  entryId: string;
  nodeId: string;
  contentType: string;
  title: string;
  culture: string | null;
  itemCount: number;
}

async function binEntries(client: McpClient = mcp): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (let skip = 0; ; skip += 200) {
    const page = await client.call('list_deleted_content', { skip, take: 200 });
    entries.push(...page.items);
    if (skip + 200 >= page.total) return entries;
  }
}

async function entryOf(title: string, culture: string | null = null): Promise<Entry> {
  const entry = (await binEntries()).find((e) => e.title === title && e.culture === culture);
  expect(entry, `bin entry '${title}'${culture ? ` (${culture})` : ''}`).toBeDefined();
  return entry!;
}

async function livePages(): Promise<{ id: string; title: string }[]> {
  const pages: { id: string; title: string }[] = [];
  for (let skip = 0; ; skip += 200) {
    const page = await mcp.call('list_content', { contentType: 'pages', skip, take: 200 });
    pages.push(...page.items);
    if (skip + 200 >= page.total) return pages;
  }
}

/** Deletes every live "E2E Bin …" page (parents first take their children), then purges every "E2E Bin …" entry. */
async function sweep(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const left = (await livePages()).filter((p) => p.title.startsWith(PREFIX));
    if (left.length === 0) break;
    await mcp.raw('delete_content', { contentType: 'pages', id: left[0].id });
  }
  // Newest first: a child binned on its own before its parent goes last.
  for (const entry of (await binEntries()).filter((e) => e.title.startsWith(PREFIX)))
    await mcp.raw('purge_deleted_content', { entryId: entry.entryId });
}

async function createPage(title: string, slug: string, parentId?: string): Promise<string> {
  const created = await mcp.call('create_content', {
    contentType: 'pages',
    fields: { title, slug, controllerName: 'GenericPage', ...(parentId ? { parentNodeId: parentId } : {}) },
  });
  const id = created.nodeId as string;
  expect(id, `node id of '${title}'`).toMatch(GUID);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  return id;
}

/** Adds a RichText widget to the page's Main zone, as a draft of the page. */
async function addWidget(page: Page, pageId: string, text: string): Promise<void> {
  await addComponent(page, pageId, 'RichText', { Content: `<p>${text}</p>` });
}

/** Adds a widget to the page's Main zone through the zone editor's API, as a draft of the page. */
async function addComponent(
  page: Page, pageId: string, componentName: string, properties: Record<string, unknown>, metadata: Record<string, unknown> = {},
): Promise<void> {
  await open(page, `/wadmin/contentzones/page/${pageId}`);
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  const response = await page.request.post('/api/contentzones/items', {
    headers: { RequestVerificationToken: token! },
    data: {
      componentName, parentPageNodeId: pageId, slotName: 'Main',
      componentPropertiesJson: JSON.stringify(properties), metadataJson: JSON.stringify(metadata),
    },
  });
  expect(response.status(), await response.text()).toBe(200);
}

async function status(url: string): Promise<number> {
  return (await api.get(url, { maxRedirects: 0 })).status();
}

async function flash(page: Page, kind: 'success' | 'danger'): Promise<string> {
  return (await page.locator(`.notification.is-${kind}`).allTextContents()).join(' ').trim();
}

function row(page: Page, title: string) {
  return page.getByTestId('recycle-bin-row').filter({ has: page.locator('.admin-list-title', { hasText: new RegExp(`^${title}$`) }) });
}

/** Opens the bin and presses `button` on the entry's row; a purge's confirm is accepted. */
async function onRow(page: Page, title: string, button: 'recycle-bin-restore' | 'recycle-bin-purge'): Promise<void> {
  await open(page, BIN);
  if (button === 'recycle-bin-purge') page.once('dialog', (dialog) => dialog.accept());
  await Promise.all([page.waitForURL(/\/wadmin\/recycle-bin/), row(page, title).getByTestId(button).click()]);
}

/** A newly registered, confirmed user with the given roles, signed in on a context of its own. */
async function signedInAs(browser: Browser, roles: string[]): Promise<Page> {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const email = uniqueEmail();
  await register(page, email);
  await confirm(page, await linkFrom((await waitForMails(email, 'Confirm your email'))[0]));
  let userId: string | undefined;
  for (let skip = 0; !userId; skip += 200) {
    const users = await mcp.call('list_users', { skip, take: 200 });
    userId = users.items.find((u: { email: string }) => u.email === email)?.userId;
    if (!userId && skip + 200 >= users.total) throw new Error(`user ${email} not listed`);
  }
  await mcp.call('set_user_roles', { userId, roles });
  await login(page, email);
  return page;
}

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  mcp = await new McpClient(api).open();
  await sweep();
});

test.afterAll(async () => {
  await sweep();
  await api.dispose();
});

test('a page with child pages and widgets goes to the bin whole, and comes back as drafts', async ({ page }) => {
  const parent = await createPage(`${PREFIX}Parent`, 'e2e-bin-parent');
  await createPage(`${PREFIX}Child`, 'e2e-bin-child', parent);
  await addWidget(page, parent, `${PREFIX}widget`);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: parent });
  expect(await (await api.get('/e2e-bin-parent')).text()).toContain(`${PREFIX}widget`);
  expect(await status('/e2e-bin-parent/e2e-bin-child')).toBe(200);

  // The Pages list says where a delete goes.
  await open(page, '/wadmin/pages');
  const trigger = page.locator(`[data-delete-trigger][data-delete-name="${PREFIX}Parent"]`);
  await expect(trigger).toHaveAttribute('data-delete-bin', /.*/);
  await trigger.evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#deleteModalTitle')).toHaveText('Move to recycle bin');
  await expect(page.locator('#deleteModalMessage')).toContainText('recycle bin');
  await Promise.all([page.waitForURL(/\/wadmin\/pages/), page.locator('#deleteModalConfirm').click()]);
  expect(await flash(page, 'danger')).toBe('');

  // Off the site and out of the lists, but in the bin with what went with it.
  expect(await status('/e2e-bin-parent')).toBe(404);
  expect(await status('/e2e-bin-parent/e2e-bin-child')).toBe(404);
  expect((await livePages()).map((p) => p.title)).not.toContain(`${PREFIX}Child`);
  const entry = await entryOf(`${PREFIX}Parent`);
  expect(entry.itemCount).toBeGreaterThanOrEqual(4); // the parent, its child, a zone and the widget at least
  await open(page, BIN);
  await expect(row(page, `${PREFIX}Parent`)).toContainText('inside it');
  await expect(row(page, `${PREFIX}Child`)).toHaveCount(0);

  // A binned item can't be edited or published.
  const refused = await mcp.raw('publish_content', { contentType: 'pages', nodeId: parent });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain('is in the recycle bin');

  // Restore: everything comes back, unpublished.
  await onRow(page, `${PREFIX}Parent`, 'recycle-bin-restore');
  expect(await flash(page, 'success')).toContain('Restored as an unpublished draft.');
  expect((await livePages()).map((p) => p.title)).toEqual(expect.arrayContaining([`${PREFIX}Parent`, `${PREFIX}Child`]));
  expect(await status('/e2e-bin-parent')).toBe(404);
  const state = await mcp.call('get_content_state', { contentType: 'pages', nodeId: parent });
  expect(JSON.stringify(state)).not.toContain('"isPublished":true');

  // Publishing puts the page, its widget and (once published too) its child back on the site.
  await mcp.call('publish_content', { contentType: 'pages', nodeId: parent });
  const child = (await livePages()).find((p) => p.title === `${PREFIX}Child`)!.id;
  await mcp.call('publish_content', { contentType: 'pages', nodeId: child });
  expect(await (await api.get('/e2e-bin-parent')).text()).toContain(`${PREFIX}widget`);
  expect(await status('/e2e-bin-parent/e2e-bin-child')).toBe(200);
});

test("a widget's own route goes with its page, and comes back once it is published again", async ({ page }) => {
  const lists = (await mcp.call('list_content', { contentType: 'articlelists', take: 200 })).items as { id: string; title: string }[];
  const listId = lists.find((l) => l.title === 'Test Articles')!.id;
  const id = await createPage(`${PREFIX}Articles`, 'e2e-bin-articles');
  await addComponent(page, id, 'Article', { ArticleListId: listId, MaxItems: 10, SortOrder: 'newest' }, { DisplayMode: 'List' });
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  const article = '/e2e-bin-articles/' + /href="\/e2e-bin-articles\/([^"]+)"/.exec(await (await api.get('/e2e-bin-articles')).text())![1];
  expect(await status(article)).toBe(200);

  await mcp.call('delete_content', { contentType: 'pages', id });
  expect(await status(article)).toBe(404);

  await mcp.call('restore_deleted_content', { entryId: (await entryOf(`${PREFIX}Articles`)).entryId });
  expect(await status(article)).toBe(404);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  expect(await status(article)).toBe(200);
});

test('a slug taken while the page was in the bin gets a suffix', async ({ page }) => {
  const first = await createPage(`${PREFIX}Slug`, 'e2e-bin-slug');
  await mcp.call('delete_content', { contentType: 'pages', id: first });
  await createPage(`${PREFIX}Slug Taker`, 'e2e-bin-slug');

  await onRow(page, `${PREFIX}Slug`, 'recycle-bin-restore');
  expect(await flash(page, 'success')).toContain("restored as 'e2e-bin-slug-2'");
  await mcp.call('publish_content', { contentType: 'pages', nodeId: first });
  expect(await status('/e2e-bin-slug-2')).toBe(200);
  expect(await status('/e2e-bin-slug')).toBe(200);
});

test('a page whose parent is gone asks where to go', async ({ page }) => {
  const lost = await createPage(`${PREFIX}Lost Parent`, 'e2e-bin-lost');
  const orphan = await createPage(`${PREFIX}Orphan`, 'e2e-bin-orphan', lost);
  await mcp.call('delete_content', { contentType: 'pages', id: orphan });
  await mcp.call('delete_content', { contentType: 'pages', id: lost });

  // While the parent is in the bin, it comes back first.
  const blocked = await mcp.raw('restore_deleted_content', { entryId: (await entryOf(`${PREFIX}Orphan`)).entryId });
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain('restore that first');

  await mcp.call('purge_deleted_content', { entryId: (await entryOf(`${PREFIX}Lost Parent`)).entryId });
  await onRow(page, `${PREFIX}Orphan`, 'recycle-bin-restore');
  await expect(page).toHaveURL(/[?&]restore=/);
  const chooser = page.getByTestId('recycle-bin-choose-parent');
  await expect(chooser).toContainText(`${PREFIX}Orphan`);
  await chooser.getByTestId('recycle-bin-parent').selectOption({ label: 'Top level' });
  await Promise.all([page.waitForURL(/\/wadmin\/recycle-bin/), chooser.getByRole('button', { name: 'Restore here' }).click()]);
  expect(await flash(page, 'success')).toContain('Restored as an unpublished draft.');
  await expect(page).not.toHaveURL(/[?&]restore=/);

  await mcp.call('publish_content', { contentType: 'pages', nodeId: orphan });
  expect(await status('/e2e-bin-orphan')).toBe(200);
});

test('a deleted translation is an entry of its own and comes back into its page', async () => {
  const id = await createPage(`${PREFIX}Translated`, 'e2e-bin-translated');
  await mcp.call('create_variant', { contentType: 'pages', nodeId: id, culture: 'fr-ca' });
  await mcp.call('update_content', { contentType: 'pages', id, culture: 'fr-ca', fields: { title: `${PREFIX}Traduit` } });
  await mcp.call('delete_variant', { contentType: 'pages', nodeId: id, culture: 'fr-ca' });

  const variants = async () => (await mcp.call('get_content_state', { contentType: 'pages', nodeId: id })).variants as { culture: string }[];
  expect((await variants()).map((v) => v.culture)).not.toContain('fr-ca');
  const entry = await entryOf(`${PREFIX}Traduit`, 'fr-ca');
  expect(entry.nodeId).toBe(id);
  expect((await livePages()).map((p) => p.title)).toContain(`${PREFIX}Translated`);

  const restored = await mcp.call('restore_deleted_content', { entryId: entry.entryId });
  expect(restored.nodeId).toBe(id);
  expect((await variants()).map((v) => v.culture)).toContain('fr-ca');
  const fr = await mcp.call('get_content', { contentType: 'pages', id, culture: 'fr-ca' });
  expect(JSON.stringify(fr)).toContain(`${PREFIX}Traduit`);
});

test('a purge deletes the entry for good', async ({ page }) => {
  const id = await createPage(`${PREFIX}Purged`, 'e2e-bin-purged');
  await mcp.call('delete_content', { contentType: 'pages', id });

  await onRow(page, `${PREFIX}Purged`, 'recycle-bin-purge');
  expect(await flash(page, 'success')).toContain('Deleted for good.');
  await expect(row(page, `${PREFIX}Purged`)).toHaveCount(0);
  expect((await binEntries()).map((e) => e.title)).not.toContain(`${PREFIX}Purged`);
  const gone = await mcp.raw('get_content', { contentType: 'pages', id });
  expect(gone.isError || gone.text === 'null', gone.text).toBe(true);
});

test('an Editor may restore but not purge what someone else created, and cannot empty the bin', async ({ browser, page }) => {
  const id = await createPage(`${PREFIX}Editor`, 'e2e-bin-editor');
  await mcp.call('delete_content', { contentType: 'pages', id });

  // The Admin sees Empty bin; the Editor does not.
  await open(page, BIN);
  await expect(page.getByTestId('recycle-bin-empty')).toBeVisible();
  const editor = await signedInAs(browser, ['Editor']);
  await open(editor, BIN);
  await expect(editor.getByTestId('recycle-bin-empty')).toHaveCount(0);
  await expect(row(editor, `${PREFIX}Editor`)).toHaveCount(1);

  await onRow(editor, `${PREFIX}Editor`, 'recycle-bin-purge');
  expect(await flash(editor, 'danger')).toContain('not allowed to permanently delete');
  await expect(row(editor, `${PREFIX}Editor`)).toHaveCount(1);

  await onRow(editor, `${PREFIX}Editor`, 'recycle-bin-restore');
  expect(await flash(editor, 'success')).toContain('Restored as an unpublished draft.');
  expect((await livePages()).map((p) => p.title)).toContain(`${PREFIX}Editor`);
  await editor.context().close();
});

test('each site has its own bin', async () => {
  const second = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'admin.second.localhost' } });
  try {
    const onSecond = await new McpClient(second).open();
    const id = await createPage(`${PREFIX}Main Site`, 'e2e-bin-main-site');
    await mcp.call('delete_content', { contentType: 'pages', id });
    const entry = await entryOf(`${PREFIX}Main Site`);

    expect((await binEntries(onSecond)).map((e) => e.title)).not.toContain(`${PREFIX}Main Site`);
    const elsewhere = await onSecond.raw('restore_deleted_content', { entryId: entry.entryId });
    expect(elsewhere.isError).toBe(true);
    const purgeElsewhere = await onSecond.raw('purge_deleted_content', { entryId: entry.entryId });
    expect(purgeElsewhere.isError).toBe(true);
    expect((await binEntries()).map((e) => e.entryId)).toContain(entry.entryId);
  } finally {
    await second.dispose();
  }
});
