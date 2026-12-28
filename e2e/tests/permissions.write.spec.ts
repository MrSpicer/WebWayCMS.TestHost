import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';

import { confirm, login, register, uniqueEmail } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';
import { GUID } from '../support/seed';

// Permission rules and review on a live host: what a role may do on an item, a widget and a language, on the screens, the
// public site and MCP. Everything is titled "E2E Perm …" (slugs e2e-perm-…) and swept before and after. The review test makes
// content blocks need approval on the default site for its duration; no other write spec publishes one there.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Perm ';
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const APPROVAL = 'Review:ApprovalTypes';
const run = Date.now().toString(36);
const ROLE = `E2E Perm ${run}`;

let api: APIRequestContext;
let mcp: McpClient;
let member: Page;
let editor: Page;

async function items(contentType: string): Promise<{ id: string; title: string }[]> {
  const all: { id: string; title: string }[] = [];
  for (let skip = 0; ; skip += 200) {
    const page = await mcp.call('list_content', { contentType, skip, take: 200 });
    all.push(...page.items);
    if (skip + 200 >= page.total) return all;
  }
}

async function sweep(): Promise<void> {
  for (const contentType of ['pages', 'contentblocks'])
    for (const item of (await items(contentType)).filter((i) => i.title.startsWith(PREFIX)))
      await mcp.raw('delete_content', { contentType, id: item.id });
  const bin = await mcp.call('list_deleted_content', { take: 200 });
  for (const entry of bin.items.filter((e: { title: string }) => e.title.startsWith(PREFIX)))
    await mcp.raw('purge_deleted_content', { entryId: entry.entryId });
}

async function createPage(title: string, slug: string): Promise<string> {
  const created = await mcp.call('create_content', { contentType: 'pages', fields: { title, slug, controllerName: 'GenericPage' } });
  expect(created.nodeId).toMatch(GUID);
  return created.nodeId;
}

async function allow(role: string, permission: string, rule: Record<string, unknown> = {}): Promise<void> {
  await mcp.call('set_permission_rule', { role, permission, effect: 'Allow', ...rule });
}

async function deny(role: string, permission: string, rule: Record<string, unknown> = {}): Promise<void> {
  await mcp.call('set_permission_rule', { role, permission, effect: 'Deny', ...rule });
}

/** A newly registered, confirmed user with `role`, signed in on a context of its own. */
async function signedInAs(browser: Browser, role: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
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
  await mcp.call('set_user_roles', { userId, roles: [role] });
  await login(page, email);
  return page;
}

/** Posts an admin form as the page's user (no redirect followed); a refusal is not a redirect back to the admin. */
async function post(page: Page, url: string, form: Record<string, string> = {}): Promise<{ status: number; location: string }> {
  await open(page, '/wadmin');
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  const response = await page.request.post(url, { form: { __RequestVerificationToken: token!, ...form }, maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location ?? '' };
}

async function expectRefused(page: Page, url: string, form: Record<string, string> = {}): Promise<void> {
  const { status, location } = await post(page, url, form);
  expect(status === 403 || location.includes('AccessDenied'), `${url}: ${status} ${location}`).toBe(true);
}

async function published(contentType: string, nodeId: string): Promise<boolean> {
  return (await mcp.call('get_content_state', { contentType, nodeId })).isPublished;
}

test.beforeAll(async ({ browser }) => {
  api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  mcp = await new McpClient(api).open();
  await sweep();
  await mcp.call('create_role', { name: ROLE });
  await allow(ROLE, 'admin.use');
  member = await signedInAs(browser, ROLE);
  editor = await signedInAs(browser, 'Editor');
});

test.afterAll(async () => {
  await mcp.raw('set_site_setting', { key: APPROVAL, value: '' });
  await member?.context().close();
  await editor?.context().close();
  await sweep();
  await api.dispose();
});

test('each right on a page is given, and refused, on its own', async () => {
  const id = await createPage(`${PREFIX}Matrix`, 'e2e-perm-matrix');
  const onItem = { nodeId: id };

  // Nothing yet: the item does not exist for them.
  await open(member, `/wadmin/pages/edit/${id}`, 404);
  await open(member, `/wadmin/pages/versions/${id}`, 404);
  await expectRefused(member, `/wadmin/pages/publish/${id}`);

  await allow(ROLE, 'content.view', onItem);
  await open(member, `/wadmin/pages/edit/${id}`);
  await expectRefused(member, `/wadmin/pages/publish/${id}`);
  await expectRefused(member, `/wadmin/pages/delete/${id}`);

  await allow(ROLE, 'content.publish', onItem);
  await post(member, `/wadmin/pages/publish/${id}`);
  expect(await published('pages', id)).toBe(true);
  await expectRefused(member, `/wadmin/pages/unpublish/${id}`);

  await allow(ROLE, 'content.unpublish', onItem);
  await post(member, `/wadmin/pages/unpublish/${id}`);
  expect(await published('pages', id)).toBe(false);
  await expectRefused(member, `/wadmin/pages/delete/${id}`);
});

test('a page publish needs Publish on its widgets, and is refused whole', async ({ page }) => {
  const id = await createPage(`${PREFIX}Cascade`, 'e2e-perm-cascade');
  await open(page, `/wadmin/contentzones/page/${id}`);
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  const added = await page.request.post('/api/contentzones/items', {
    headers: { RequestVerificationToken: token! },
    data: { componentName: 'RichText', parentPageNodeId: id, slotName: 'Main', componentPropertiesJson: JSON.stringify({ Content: `<p>${PREFIX}widget</p>` }) },
  });
  expect(added.status(), await added.text()).toBe(200);
  await allow(ROLE, 'content.view', { nodeId: id });
  await allow(ROLE, 'content.publish', { nodeId: id, coverage: 'Item' });

  await post(member, `/wadmin/pages/publish/${id}`);
  expect(await published('pages', id)).toBe(false);

  await allow(ROLE, 'content.publish', { nodeId: id });
  await post(member, `/wadmin/pages/publish/${id}`);
  expect(await published('pages', id)).toBe(true);
  expect(await (await api.get('/e2e-perm-cascade')).text()).toContain(`${PREFIX}widget`);

  // A View rule on the item hides it from the public site: an anonymous visitor is asked to sign in, a member gets a 404.
  await deny('Everyone', 'content.view', { nodeId: id });
  // A context made in this file starts with its storageState (the admin's session) unless it is given an empty one.
  const visitor = await playwrightRequest.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
  const anonymous = await visitor.get('/e2e-perm-cascade', { maxRedirects: 0 });
  expect(anonymous.status()).toBe(302);
  expect(anonymous.headers().location).toContain('/Identity/Account/Login');
  await visitor.dispose();
  await deny(ROLE, 'content.view', { nodeId: id });
  await open(member, '/e2e-perm-cascade', 404);
  await open(member, `/wadmin/contentzones/page/${id}`, 404);
});

test("an item's Permissions screen sets a rule's language, segment and state", async ({ page }) => {
  const id = await createPage(`${PREFIX}Conditions`, 'e2e-perm-conditions');
  await open(page, `/wadmin/pages/permissions/${id}`);
  const form = page.getByTestId('item-rule-add');
  await form.locator('#rule-role').selectOption(ROLE);
  await form.locator('#rule-permission').selectOption('content.edit');
  await form.locator('#rule-culture').fill('fr');
  await form.locator('#rule-segment').fill('vip');
  await form.locator('#rule-state').selectOption('InReview');
  await form.getByRole('button', { name: 'Add rule' }).click();

  const rule = page.getByTestId('item-rule');
  await expect(rule).toHaveCount(1);
  await expect(rule).toContainText('Language: fr');
  await expect(rule).toContainText('Segment: vip');
  await expect(rule).toContainText('State:');
  expect(JSON.stringify(await mcp.call('list_permission_rules', { nodeId: id }))).toContain('vip');

  await rule.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('item-rules-empty')).toBeVisible();
});

/** Adds a RichText widget to the page's Main zone, and gives the ids of the widget and the zone. */
async function addWidget(page: Page, pageId: string, text: string): Promise<{ itemId: string; zoneId: string }> {
  await open(page, `/wadmin/contentzones/page/${pageId}`);
  const added = await tryAddWidget(page, pageId, text);
  expect(added.status(), await added.text()).toBe(200);
  return added.json();
}

/** Posts a widget as the page's user, from the admin page it has open. */
async function tryAddWidget(page: Page, pageId: string, text: string) {
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  return page.request.post('/api/contentzones/items', {
    headers: { RequestVerificationToken: token! },
    data: { componentName: 'RichText', parentPageNodeId: pageId, slotName: 'Main', componentPropertiesJson: JSON.stringify({ Content: `<p>${text}</p>` }) },
  });
}

/** The grid's select for a role and permission in the open settings dialog. */
function gridCell(dialog: Locator, role: string, permission: string): Locator {
  return dialog.locator(`tr[data-role="${role}"] td[data-permission="${permission}"] select`);
}

test('a widget\'s permissions are set from the page editor, live without a publish', async ({ page }) => {
  const id = await createPage(`${PREFIX}Cog`, 'e2e-perm-cog');
  const { itemId } = await addWidget(page, id, `${PREFIX}cog widget`);
  await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  // An anonymous visitor (without this, a context starts with the admin's session, which sees everything).
  const visitor = await playwrightRequest.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
  const live = async () => (await visitor.get('/e2e-perm-cog')).text();
  expect(await live()).toContain(`${PREFIX}cog widget`);

  await open(page, `/wadmin/contentzones/page/${id}`);
  await page.locator(`.zone-object-edit[data-item-id="${itemId}"] .zone-settings-item`).click();
  const dialog = page.locator('.cz-settings-modal.is-active');
  await expect(dialog.locator('.cz-settings-save')).toBeVisible();
  await expect(dialog.locator('.cz-permissions-save')).toBeHidden();
  await dialog.getByRole('tab', { name: 'Permissions' }).click();
  await expect(dialog.locator('.cz-settings-save')).toBeHidden();
  const save = dialog.getByRole('button', { name: 'Save permissions' });
  await expect(save).toBeDisabled();

  await gridCell(dialog, 'Everyone', 'content.view').selectOption('Deny');
  await save.click();
  await expect(dialog.getByTestId('item-permission-result')).toContainText('Changed cells: 1');
  await expect(gridCell(dialog, 'Everyone', 'content.view')).toHaveValue('Deny');
  expect(await live()).not.toContain(`${PREFIX}cog widget`);

  await gridCell(dialog, 'Everyone', 'content.view').selectOption('');
  await save.click();
  await expect(gridCell(dialog, 'Everyone', 'content.view')).toHaveValue('');
  await expect(save).toBeDisabled();
  // The cell and the button look the same before the save has finished, so wait for the live page.
  await expect.poll(live).toContain(`${PREFIX}cog widget`);
  await visitor.dispose();

  // A rule the grid has no cell for is counted, and the full screen is one click away.
  await expect(dialog.getByTestId('item-permission-other')).toHaveCount(0);
  await allow(ROLE, 'content.edit', { nodeId: itemId, culture: 'fr' });
  await dialog.locator('.cancel-btn').click();
  await page.locator(`.zone-object-edit[data-item-id="${itemId}"] .zone-settings-item`).click();
  await dialog.getByRole('tab', { name: 'Permissions' }).click();
  await expect(dialog.getByTestId('item-permission-other')).toContainText('1');
  const [full] = await Promise.all([page.waitForEvent('popup'), dialog.getByRole('link', { name: 'Open all permissions' }).click()]);
  await expect(full.getByTestId('item-rule')).toContainText('Language: fr');
  await full.close();
});

test('a zone\'s cog says who may add widgets to it', async ({ page }) => {
  const id = await createPage(`${PREFIX}Zone`, 'e2e-perm-zone');
  await addWidget(page, id, `${PREFIX}first`);
  for (const permission of ['content.view', 'content.create', 'content.edit']) await allow(ROLE, permission, { nodeId: id });
  await open(member, `/wadmin/contentzones/page/${id}`);
  const before = await tryAddWidget(member, id, `${PREFIX}second`);
  expect(before.status(), await before.text()).toBe(200);

  // Someone who may not manage roles gets the settings dialog without permissions, and no zone cog.
  await expect(member.locator('.zone-permissions')).toHaveCount(0);
  await member.locator('.zone-settings-item').first().click();
  await expect(member.locator('.cz-settings-modal.is-active')).toBeVisible();
  await expect(member.locator('.cz-settings-tabs')).toHaveCount(0);

  await open(page, `/wadmin/contentzones/page/${id}`);
  await page.getByRole('button', { name: 'Permissions of zone Main' }).click();
  const dialog = page.locator('.cz-settings-modal.is-active');
  await expect(dialog.getByRole('tab')).toHaveCount(0);
  await expect(dialog.getByRole('columnheader', { name: 'Add widgets' })).toBeVisible();
  await expect(dialog.locator(`tr[data-role="${ROLE}"] td[data-permission="content.create"] [data-inherited]`)).toHaveAttribute('data-inherited', 'allow');
  await gridCell(dialog, ROLE, 'content.create').selectOption('Deny');
  await dialog.getByRole('button', { name: 'Save permissions' }).click();
  await expect(dialog.getByTestId('item-permission-result')).toContainText('Changed cells: 1');

  const refused = await tryAddWidget(member, id, `${PREFIX}third`);
  expect(refused.ok()).toBe(false);
  await open(page, `/wadmin/contentzones/page/${id}`);
  await expect(page.locator('.zone-object-edit')).toHaveCount(2);
});

test('the role matrix has a Delete column for widgets and page types', async ({ page }) => {
  for (const tab of ['widgets', 'pagetypes']) {
    await open(page, `/wadmin/roles?role=${encodeURIComponent(ROLE)}&tab=${tab}`);
    await expect(page.getByRole('columnheader', { name: 'Delete', exact: true })).toBeVisible();
  }
});

test('a type that needs approval is published only once approved, by someone who may', async () => {
  await mcp.call('set_site_setting', { key: APPROVAL, value: 'contentblocks' });
  const { nodeId } = await mcp.call('create_content', {
    contentType: 'contentblocks', fields: { title: `${PREFIX}Review`, content: '<p>review</p>' },
  });

  // The Editor may submit, but not publish the draft or approve it.
  await open(editor, `/wadmin/contentblocks/edit/${nodeId}`);
  await expect(editor.locator('button[name="submitAction"][value="submit"]')).toBeVisible();
  await expect(editor.locator('button[name="submitAction"][value="publish"]')).toHaveCount(0);
  await post(editor, `/wadmin/contentblocks/publish/${nodeId}`);
  expect(await published('contentblocks', nodeId)).toBe(false);
  await post(editor, `/wadmin/contentblocks/review/${nodeId}`, { reviewAction: 'submit' });
  await expectRefused(editor, `/wadmin/contentblocks/review/${nodeId}`, { reviewAction: 'approve' });
  await post(editor, `/wadmin/contentblocks/publish/${nodeId}`);
  expect(await published('contentblocks', nodeId)).toBe(false);

  // Rejected: back to a draft. Submitted and approved: the Editor publishes it.
  await mcp.call('review_content', { contentType: 'contentblocks', nodeId, action: 'reject', reason: 'not yet' });
  await post(editor, `/wadmin/contentblocks/publish/${nodeId}`);
  expect(await published('contentblocks', nodeId)).toBe(false);
  await post(editor, `/wadmin/contentblocks/review/${nodeId}`, { reviewAction: 'submit' });
  await mcp.call('review_content', { contentType: 'contentblocks', nodeId, action: 'approve' });
  await post(editor, `/wadmin/contentblocks/publish/${nodeId}`);
  expect(await published('contentblocks', nodeId)).toBe(true);
});

test('the MCP schema, registry, media and editor tools answer an Admin', async () => {
  expect((await mcp.call('describe_content_type', { contentType: 'pages' })).fields.length).toBeGreaterThan(0);
  const widgets: { name: string }[] = await mcp.call('list_registry', { contentType: 'contentzones' });
  expect(widgets.map((w) => w.name)).toContain('RichText');
  expect(Array.isArray(await mcp.call('list_media', {}))).toBe(true);
  expect(Array.isArray(await mcp.call('list_active_editors', {}))).toBe(true);
});
