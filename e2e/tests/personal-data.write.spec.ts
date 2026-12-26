import { readFile } from 'node:fs/promises';

import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

import { confirm, login, PASSWORD, register, submitLogin, uniqueEmail } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';

// Exporting and erasing a user's personal data, and who may: an Admin of one site only can't, once the user has worked on
// another site. The users it erases are its own; the one page it makes is purged at the end.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const SECOND_ADMIN = BASE_URL.replace('localhost', 'admin.second.localhost');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'XKX%aeOtKcte7jBcHn';

let contexts: APIRequestContext[];
let mcp: McpClient;
let onSecond: McpClient;

test.beforeAll(async () => {
  contexts = [
    await playwrightRequest.newContext({ baseURL: BASE_URL }),
    await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'admin.second.localhost' } }),
  ];
  mcp = await new McpClient(contexts[0]).open();
  onSecond = await new McpClient(contexts[1]).open();
});

test.afterAll(async () => {
  await Promise.all(contexts.map((context) => context.dispose()));
});

/** Registers and confirms a new account in a browser of its own; it is not signed in. */
async function account(browser: Browser): Promise<{ page: Page; email: string; id: string }> {
  const context = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const email = uniqueEmail();
  await register(page, email);
  await confirm(page, await linkFrom((await waitForMails(email, 'Confirm your email'))[0]));
  for (let skip = 0; ; skip += 200) {
    const users = await mcp.call('list_users', { skip, take: 200 });
    const id = users.items.find((u: { email: string }) => u.email === email)?.userId;
    if (id) return { page, email, id };
    if (skip + 200 >= users.total) throw new Error(`user ${email} not listed`);
  }
}

async function confirmModal(page: Page, password: string): Promise<void> {
  const modal = page.locator('#deleteConfirmModal');
  await expect(modal).toBeVisible();
  await modal.locator('#deleteModalPassword').fill(password);
  await modal.locator('#deleteModalConfirm').click();
}

const SECRETS = /passwordHash|securityStamp|authenticatorKey|recoveryCode|tokenHash/i;

test('an Admin exports and purges a user; an Admin of another site only may not', async ({ page, browser }) => {
  const title = `E2E Personal ${Date.now()}`;
  const nodeId = (await mcp.call('create_content', {
    contentType: 'pages', fields: { title, slug: title.toLowerCase().replaceAll(' ', '-'), controllerName: 'GenericPage' },
  })).nodeId as string;
  const user = await account(browser);
  const siteAdmin = await account(browser);
  try {
    // The user publishes a page of the default site as its Editor, then belongs to the second site only.
    await mcp.call('set_user_roles', { userId: user.id, roles: ['Editor'] });
    await login(user.page, user.email);
    await open(user.page, '/wadmin/pages');
    const row = user.page.locator(`form[action*="${nodeId}"]`);
    await row.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(row.getByRole('button', { name: 'Unpublish', exact: true })).toBeVisible();
    await mcp.call('set_user_roles', { userId: user.id, roles: [] });
    await onSecond.call('set_site_grants', { userId: user.id, roles: ['User'], scope: 'Site' });
    await onSecond.call('set_site_grants', { userId: siteAdmin.id, roles: ['Admin'], scope: 'Site' });

    await siteAdmin.page.goto(`${SECOND_ADMIN}/Identity/Account/Login`);
    await siteAdmin.page.locator('input[name="Input.Email"]').fill(siteAdmin.email);
    await siteAdmin.page.locator('input[name="Input.Password"]').fill(PASSWORD);
    await siteAdmin.page.locator('#login-submit').click();
    await siteAdmin.page.waitForURL((url) => !url.pathname.startsWith('/Identity/Account/Login'));
    await siteAdmin.page.goto(`${SECOND_ADMIN}/wadmin/users/edit/${user.id}`);
    await expect(siteAdmin.page.locator('[data-testid="user-detail"]')).toHaveAttribute('data-user-email', user.email);
    let downloaded = false;
    siteAdmin.page.on('download', () => { downloaded = true; });
    await siteAdmin.page.getByTestId('user-export').getByRole('button').click();
    await siteAdmin.page.waitForURL(/AccessDenied/i);
    expect(downloaded).toBe(false);

    // The system Admin may: the file holds the account and the page, and no secret.
    await page.goto(`/wadmin/users/edit/${user.id}`);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByTestId('user-export').getByRole('button').click(),
    ]);
    const json = await readFile(await download.path(), 'utf8');
    expect(json).toContain(user.email);
    expect(json).toContain(nodeId);
    expect(json).not.toMatch(SECRETS);

    await mcp.call('delete_user', { userId: user.id });
    await siteAdmin.page.goto(`${SECOND_ADMIN}/wadmin/users/edit/${user.id}`);
    await siteAdmin.page.locator('#user-purge').click();
    await confirmModal(siteAdmin.page, PASSWORD);
    await expect(siteAdmin.page.locator('.admin-flash .notification.is-danger')).toContainText('access or content on other sites');

    await page.goto(`/wadmin/users/edit/${user.id}`);
    await page.locator('#user-purge').click();
    await confirmModal(page, ADMIN_PASSWORD);
    await expect(page.locator('.admin-flash .notification.is-success')).toContainText('User permanently deleted.');
    expect((await mcp.raw('get_user', { userId: user.id })).isError).toBe(true);
    expect((await mcp.call('list_logs', { text: user.email })).total, 'log entries with the email').toBe(0);
    await submitLogin(user.page, user.email);
    await expect(user.page.getByText('Invalid login attempt.')).toBeVisible();
  } finally {
    await mcp.raw('delete_content', { contentType: 'pages', id: nodeId });
    const entries = (await mcp.call('list_deleted_content', { contentType: 'pages', take: 200 })).items;
    for (const entry of entries.filter((e: { nodeId: string }) => e.nodeId === nodeId))
      await mcp.raw('purge_deleted_content', { entryId: entry.entryId });
    await mcp.raw('delete_user', { userId: siteAdmin.id });
    await mcp.raw('purge_user', { userId: siteAdmin.id });
    await Promise.all([user, siteAdmin].map((u) => u.page.context().close()));
  }
});

test('a user downloads their own data and erases their account, each with their password', async ({ browser }) => {
  const { page, email, id } = await account(browser);
  await login(page, email);

  await page.goto('/Identity/Account/Manage/PersonalData');
  const form = page.locator('form[action*="DownloadPersonalData"]');
  await form.locator('input[type="password"]').fill(PASSWORD);
  const [download] = await Promise.all([page.waitForEvent('download'), form.locator('button[type="submit"]').click()]);
  const json = await readFile(await download.path(), 'utf8');
  expect(json).toContain(email);
  expect(json).not.toMatch(SECRETS);

  await page.goto('/Identity/Account/Manage/DeletePersonalData');
  await page.locator('input[name="Input.Password"]').fill('not-my-password');
  await page.locator('form button[type="submit"]').last().click();
  await expect(page.getByText('Incorrect password.')).toBeVisible();
  await page.locator('input[name="Input.Password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').last().click();
  await expect(page).toHaveURL(new RegExp(`^${BASE_URL}/$`));

  expect((await mcp.raw('get_user', { userId: id })).isError).toBe(true);
  expect((await mcp.call('list_logs', { text: email })).total, 'log entries with the email').toBe(0);
  await submitLogin(page, email);
  await expect(page.getByText('Invalid login attempt.')).toBeVisible();
  await page.context().close();
});
