import { expect, test, type APIRequestContext } from '@playwright/test';

import { createToken, expectSignedIn, newUser, PASSWORD, submitLogin, uniqueEmail, userIdOf } from '../support/account';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';
import { on, sites } from '../support/sites';

// The user, role and permission tools. What the same actions do through the screens is in users.write and permissions.write.

let web: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  web = await on('localhost');
  mcp = await new McpClient(web).open();
});

test.afterAll(() => web.dispose());

const user = (userId: string) => mcp.call('get_user', { userId });

test('a user is invited, invited again, changed and confirmed', async () => {
  const email = uniqueEmail();
  await mcp.call('invite_user', { email, roles: ['Editor'], displayName: 'Tool Person' });
  const userId = await userIdOf(mcp, email);
  expect(await user(userId)).toMatchObject({ isInvitePending: true, displayName: 'Tool Person', emailConfirmed: false });
  expect((await user(userId)).roles).toContain('Editor');
  await mcp.call('resend_invitation', { userId });
  expect((await waitForMails(email, "You're invited", 2)).length).toBe(2);

  await mcp.call('update_user', { userId, firstName: 'Tool', phoneNumber: '+1 555 0100' });
  expect(await user(userId)).toMatchObject({ firstName: 'Tool', phoneNumber: '+1 555 0100', displayName: 'Tool Person' });
  await mcp.call('update_user', { userId, displayName: '' });
  expect((await user(userId)).displayName ?? '').toBe('');

  await mcp.call('confirm_user_email', { userId });
  expect((await user(userId)).emailConfirmed).toBe(true);
  const none = await mcp.raw('remove_user_external_login', { userId, loginProvider: 'GitHub', providerKey: 'x' });
  expect(none.isError, none.text).toBe(true);
});

test('a confirmation and a password reset are mailed', async ({ page }) => {
  const email = uniqueEmail();
  await page.goto('/Identity/Account/Register');
  await page.locator('input[name="Input.Email"]').fill(email);
  await page.locator('input[name="Input.Password"]').fill(PASSWORD);
  await page.locator('input[name="Input.ConfirmPassword"]').fill(PASSWORD);
  await page.locator('#registerSubmit').click();
  await waitForMails(email, 'Confirm your email');
  const userId = await userIdOf(mcp, email);
  await mcp.call('send_confirmation_email', { userId });
  const [second] = await waitForMails(email, 'Confirm your email', 2);
  await page.goto(await linkFrom(second));
  await expect.poll(async () => (await user(userId)).emailConfirmed).toBe(true);

  await mcp.call('send_password_reset', { userId });
  expect(await linkFrom((await waitForMails(email, 'Reset Password'))[0])).toContain('/Identity/Account/ResetPassword');
});

test('a user is locked out, let in again, deleted and restored; their tokens end when revoked', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page, email } = await newUser(browser);
  const userId = await userIdOf(mcp, email);
  const canSignIn = async () => {
    await page.context().clearCookies();
    await submitLogin(page, email);
    await page.waitForLoadState();
    const response = await page.goto('/Identity/Account/Manage');
    return !response!.url().includes('/Login');
  };

  // A token needs a role that may use one.
  const role = `E2E Tool Tokens ${Date.now()}`;
  await mcp.call('create_role', { name: role });
  await mcp.call('set_permission_rule', { role, permission: 'mcp.use', effect: 'Allow' });
  await mcp.call('set_user_roles', { userId, roles: [role] });
  await mcp.call('lock_user', { userId });
  expect(await canSignIn()).toBe(false);
  await mcp.call('unlock_user', { userId });
  expect(await canSignIn()).toBe(true);
  await expectSignedIn(page);

  const token = await createToken(page, 'E2E revoked');
  expect((await user(userId)).activeApiTokenCount).toBe(1);
  await new McpClient(web, token).open();
  await mcp.call('revoke_user_api_tokens', { userId });
  expect((await user(userId)).activeApiTokenCount).toBe(0);
  await expect.poll(async () => (await web.post('/mcp', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  })).status()).toBe(401);

  const stamp = await mcp.raw('sign_out_user_everywhere', { userId });
  expect(stamp.isError, stamp.text).toBe(false);

  const data = await mcp.call('export_user_data', { userId });
  expect(data.userId).toBe(userId);
  expect(JSON.stringify(data.catalog)).toContain(email);
  expect(data.tenants.length).toBeGreaterThanOrEqual(2);

  await mcp.call('delete_user', { userId });
  expect((await user(userId)).deletedUtc).toBeTruthy();
  await mcp.call('restore_user', { userId });
  expect((await user(userId)).deletedUtc).toBeFalsy();
  expect(await canSignIn()).toBe(true);
  await page.context().close();
});

test('a role is renamed and deleted, never a built-in one or one with members', async () => {
  const name = `E2E Tool Role ${Date.now()}`;
  const roles = async () => (await mcp.call('list_roles', {})).map((r: { name: string }) => r.name);
  await mcp.call('create_role', { name });
  await mcp.call('rename_role', { name, newName: `${name} B` });
  expect(await roles()).toContain(`${name} B`);
  expect(await roles()).not.toContain(name);

  const email = uniqueEmail();
  await mcp.call('invite_user', { email, roles: [`${name} B`] });
  expect((await mcp.raw('delete_role', { name: `${name} B` })).isError, 'it has a member').toBe(true);
  await mcp.call('set_user_roles', { userId: await userIdOf(mcp, email), roles: [] });
  await mcp.call('delete_role', { name: `${name} B` });
  expect(await roles()).not.toContain(`${name} B`);
  expect((await mcp.raw('delete_role', { name: 'Editor' })).isError).toBe(true);
  expect((await mcp.raw('rename_role', { name: 'Editor', newName: 'X' })).isError).toBe(true);
});

test('permissions are listed, and an answer says which rule gave it', async () => {
  const { permissions } = await mcp.call('list_permissions', {});
  const keys = permissions.map((p: { key: string }) => p.key);
  for (const key of ['content.view', 'content.publish', 'content.redact', 'recyclebin.empty', 'users.manage'])
    expect(keys).toContain(key);

  const ask = (role: string, permission: string) => mcp.call('explain_permission', { role, permission, target: 'contentType', targetKey: 'articles' });
  expect(await ask('Editor', 'content.publish')).toMatchObject({ allowed: true, rule: { role: 'Editor' } });
  expect((await ask('Editor', 'content.approve')).allowed).toBe(false);

  // The rules in the corporate site's seed file are that site's.
  const corporate = await on(sites.corporate.adminHost);
  const there = await new McpClient(corporate).open();
  const press = { role: 'Press Officers', permission: 'content.edit', target: 'contentType', targetKey: 'articles' };
  expect((await there.call('explain_permission', press)).allowed).toBe(true);
  expect((await mcp.call('explain_permission', press)).allowed).toBe(false);
  await corporate.dispose();
});

test('the grants of a site are listed: a role given on one site does not show on another', async () => {
  const email = uniqueEmail();
  await mcp.call('invite_user', { email });
  const userId = await userIdOf(mcp, email);
  await mcp.call('set_site_grants', { userId, roles: ['Editor'], scope: 'Site', scopeId: sites.shop.id });
  const grants = async (siteId: string) =>
    (await mcp.call('list_site_grants', { siteId })).filter((g: { userId: string; roleName: string }) => g.userId === userId && g.roleName === 'Editor');
  expect(await grants(sites.shop.id)).toHaveLength(1);
  expect(await grants(sites.magazine.id)).toHaveLength(0);
});
