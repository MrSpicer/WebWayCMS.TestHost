import { expect, test, type Browser, type Page } from '@playwright/test';

import { confirm, expectSignedIn, login, PASSWORD, register, submitLogin } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { linkFrom, waitForMails } from '../support/mail';

// User management through the seeded /wadmin/users page (the Users widget in List mode, which owns
// edit/{userId}) and /wadmin/roles page (the User Roles widget), as the seeded admin. Account emails are read from the stack's
// smtp4dev. Test users are left in the database (except the one purged on purpose), so they are named
// "a-e2e-<reverse timestamp>-…": they sort before the seeded admin and the newest run's users come first,
// which keeps them on the list's first page however many runs the stack has seen.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'XKX%aeOtKcte7jBcHn';
const USERS = '/wadmin/users';
const ROLES = '/wadmin/roles';
const run = String(1e13 - Date.now());

const INVITE_SUBJECT = "You're invited";
const CONFIRM_SUBJECT = 'Confirm your email';
const RESET_SUBJECT = 'Reset Password';
const CHANGED_SUBJECT = 'Your account email was changed';

function email(tag: string): string {
  return `a-e2e-${run}-${tag}@example.test`;
}

async function expectFlash(page: Page, kind: 'success' | 'danger', text: string | RegExp): Promise<void> {
  await expect(page.locator(`.admin-flash .notification.is-${kind}`)).toContainText(text);
}

/** The user's row on the list (first page, optional status filter). */
async function row(page: Page, address: string, status = '') {
  await page.goto(status ? `${USERS}?status=${status}` : USERS);
  return page.locator(`tr[data-user-email="${address}"]`);
}

/** The seeded admin's row, by role: the users earlier runs left behind sort before it and can fill the first page. */
async function adminRow(page: Page) {
  await page.goto(`${USERS}?role=Admin`);
  return page.locator(`tr[data-user-email="${ADMIN_EMAIL}"]`);
}

async function openUser(page: Page, address: string, status = ''): Promise<void> {
  await (await row(page, address, status)).locator('a.admin-list-title').click();
  await expect(page.locator('[data-testid="user-detail"]')).toHaveAttribute('data-user-email', address);
}

async function invite(page: Page, address: string, roles: string[] = [], displayName = ''): Promise<void> {
  await page.goto(USERS);
  const form = page.locator('[data-testid="invite-user"]');
  await form.locator('summary').click();
  await form.locator('#invite-email').fill(address);
  if (displayName) await form.locator('#invite-display-name').fill(displayName);
  for (const role of roles) await form.locator(`input[name="roles"][value="${role}"]`).check();
  await form.locator('#invite-submit').click();
  await expectFlash(page, 'success', `Invited ${address}.`);
}

/** Opens the newest invitation to `address` and sets the password (which also confirms the email). */
async function acceptInvitation(page: Page, address: string, password = PASSWORD): Promise<void> {
  const [mail] = await waitForMails(address, INVITE_SUBJECT);
  await page.goto(await linkFrom(mail));
  await page.locator('input[name="Input.Password"]').fill(password);
  await page.locator('input[name="Input.ConfirmPassword"]').fill(password);
  await page.locator('#accept-invitation-submit').click();
  await expect(page.locator('[data-testid="invitation-accepted"]')).toBeVisible();
}

/** A signed-out browser for acting as another user. */
async function anonymous(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  return { context, page: await context.newPage() };
}

/** An active user created by invitation (in its own signed-out browser), ready for the admin to manage. */
async function activeUser(page: Page, browser: Browser, baseURL: string | undefined, tag: string, roles: string[] = ['User']) {
  const address = email(tag);
  await invite(page, address, roles);
  const other = await anonymous(browser, baseURL);
  await acceptInvitation(other.page, address);
  await other.context.close();
  return address;
}

async function clickAction(page: Page, label: string): Promise<void> {
  await page.locator('[data-testid="user-detail"]').getByRole('button', { name: label, exact: true }).click();
}

async function status(page: Page): Promise<string> {
  return (await page.locator('[data-testid="user-detail"] [data-testid="user-status"]').textContent())?.trim() ?? '';
}

/** Confirms the shared delete modal, entering `password` when it asks for one. */
async function confirmModal(page: Page, password: string): Promise<void> {
  const modal = page.locator('#deleteConfirmModal');
  await expect(modal).toBeVisible();
  await modal.locator('#deleteModalPassword').fill(password);
  await modal.locator('#deleteModalConfirm').click();
}

test.describe('user management', () => {
  test('the seeded Users and Roles pages, each linked from the admin navbar', async ({ page }) => {
    await page.goto('/wadmin');
    await page.locator('.navbar').getByRole('link', { name: 'Users', exact: true }).click();
    await expect(page).toHaveURL(/\/wadmin\/users$/);
    await expect(page.locator('[data-testid="user-roles-widget"]')).toHaveCount(0);
    await expect((await adminRow(page)).locator('[data-testid="user-roles"]')).toContainText('Admin');

    await page.locator('.navbar').getByRole('link', { name: 'Roles', exact: true }).click();
    await expect(page).toHaveURL(/\/wadmin\/roles$/);
    await expect(page.locator('[data-testid="users-widget"]')).toHaveCount(0);
    for (const role of ['Admin', 'Editor', 'User']) {
      await expect(page.locator(`tr[data-testid="role-row"][data-role-name="${role}"]`)).toContainText('Built-in');
    }
  });

  test('invite → accept → sign in; the link works once and the user shows as active', async ({ page, browser, baseURL }) => {
    const address = email('invite');
    await invite(page, address, ['Editor'], 'Invited Person');

    const listed = await row(page, address, 'unconfirmed');
    await expect(listed.locator('[data-testid="user-status"]')).toHaveText('Invited');
    await expect(listed.locator('[data-testid="user-roles"]')).toContainText('Editor');
    await expect(listed.locator('[data-testid="user-roles"]')).toContainText('User');

    const other = await anonymous(browser, baseURL);
    await acceptInvitation(other.page, address);
    const [mail] = await waitForMails(address, INVITE_SUBJECT);
    await other.page.goto(await linkFrom(mail));
    await expect(other.page.locator('[data-testid="invitation-invalid"]')).toBeVisible();
    await login(other.page, address);
    await other.context.close();

    await openUser(page, address);
    expect(await status(page)).toBe('Active');
    await expect(page.locator('[data-testid="user-last-login"]')).not.toHaveText('Never');
  });

  test('role and status filters, and paging by offset', async ({ page }) => {
    await page.goto(`${USERS}?role=Editor`);
    const roleCells = page.locator('tr[data-testid="user-row"] [data-testid="user-roles"]');
    await expect(roleCells.first()).toBeVisible();
    for (const cell of await roleCells.all()) await expect(cell).toContainText('Editor');

    await page.goto(`${USERS}?status=active`);
    for (const tag of await page.locator('tr[data-testid="user-row"] [data-testid="user-status"]').all()) {
      await expect(tag).toHaveText('Active');
    }

    await page.goto(`${USERS}?skip=1`);
    await expect(page.locator('[data-testid="users-pager"]')).toContainText('Showing 2–');
    await expect(page.locator('[data-testid="users-pager"] a[rel="prev"]')).toHaveAttribute('href', USERS);
  });

  test('edit profile and phone; an email change must be confirmed and notifies the old address', async ({ page, browser, baseURL }) => {
    const address = await activeUser(page, browser, baseURL, 'edit');
    const changed = email('edited');

    await openUser(page, address);
    const form = page.locator('[data-testid="user-account-form"]');
    await form.locator('#user-display-name').fill('Edited Name');
    await form.locator('#user-phone').fill('555-0100');
    await form.locator('#user-save').click();
    await expectFlash(page, 'success', 'Saved.');
    await expect(form.locator('#user-display-name')).toHaveValue('Edited Name');
    await expect(form.locator('#user-phone')).toHaveValue('555-0100');

    await form.locator('#user-email').fill(changed);
    await form.locator('#user-save').click();
    await expectFlash(page, 'success', `A notification was sent to ${address}`);
    expect(await status(page)).toBe('Unconfirmed');
    await waitForMails(address, CHANGED_SUBJECT);
    const [confirmation] = await waitForMails(changed, CONFIRM_SUBJECT);

    const other = await anonymous(browser, baseURL);
    await submitLogin(other.page, changed);
    await expect(other.page.getByText('Invalid login attempt.')).toBeVisible();
    await confirm(other.page, await linkFrom(confirmation));
    await login(other.page, changed);
    await other.context.close();
  });

  test('roles: assign, granting Admin needs your password, custom role create / rename / delete', async ({ page, browser, baseURL }) => {
    const address = await activeUser(page, browser, baseURL, 'roles');
    const role = `E2E Role ${run}`;
    const renamed = `${role} Renamed`;

    await page.goto(ROLES);
    await page.locator('#new-role-name').fill(role);
    await page.locator('#create-role-submit').click();
    await expectFlash(page, 'success', `Role '${role}' created.`);
    await expect(page.locator('tr[data-role-name="Admin"] input[name="newName"]')).toHaveCount(0);

    await openUser(page, address);
    const roles = page.locator('[data-testid="user-roles-form"]');
    await roles.locator(`input[value="${role}"]`).check();
    await roles.locator('#roles-save').click();
    await expectFlash(page, 'success', 'Roles saved.');

    await page.goto(ROLES);
    const roleRow = page.locator(`tr[data-role-name="${role}"]`);
    await expect(roleRow.locator('[data-testid="role-members"]')).toHaveText('1');
    await expect(roleRow.getByRole('button', { name: `Delete ${role}` })).toBeDisabled();
    await roleRow.locator('input[name="newName"]').fill(renamed);
    await roleRow.getByRole('button', { name: 'Rename' }).click();
    await expectFlash(page, 'success', `Role renamed to '${renamed}'.`);

    await openUser(page, address);
    await roles.locator('input[value="Admin"]').check();
    await roles.locator('#roles-password').fill('not-my-password');
    await roles.locator('#roles-save').click();
    await expectFlash(page, 'danger', 'Your password is incorrect.');
    await roles.locator('input[value="Admin"]').check();
    await roles.locator('#roles-password').fill(ADMIN_PASSWORD);
    await roles.locator('#roles-save').click();
    await expectFlash(page, 'success', 'Roles saved.');

    await roles.locator('input[value="Admin"]').uncheck();
    await roles.locator(`input[value="${renamed}"]`).uncheck();
    await roles.locator('#roles-save').click();
    await expectFlash(page, 'success', 'Roles saved.');

    await page.goto(ROLES);
    await page.locator(`tr[data-role-name="${renamed}"]`).getByRole('button', { name: `Delete ${renamed}` }).click();
    await expectFlash(page, 'success', `Role '${renamed}' deleted.`);
    await expect(page.locator(`tr[data-role-name="${renamed}"]`)).toHaveCount(0);
  });

  test('send a password reset email; the link sets a new password', async ({ page, browser, baseURL }) => {
    const address = await activeUser(page, browser, baseURL, 'reset');
    const newPassword = 'E2e-Admin-Reset3#';

    await openUser(page, address);
    await clickAction(page, 'Send password reset');
    await expectFlash(page, 'success', `Sent a password reset email to ${address}.`);

    const other = await anonymous(browser, baseURL);
    const [mail] = await waitForMails(address, RESET_SUBJECT);
    await other.page.goto(await linkFrom(mail));
    await other.page.locator('input[name="Input.Email"]').fill(address);
    await other.page.locator('input[name="Input.Password"]').fill(newPassword);
    await other.page.locator('input[name="Input.ConfirmPassword"]').fill(newPassword);
    await other.page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(other.page).toHaveURL(/ResetPasswordConfirmation/);
    await login(other.page, address, newPassword);
    await other.context.close();
  });

  test('a self-registered user gets the User role; resend confirmation, then confirm by hand', async ({ page, browser, baseURL }) => {
    const address = email('registered');
    const other = await anonymous(browser, baseURL);
    await register(other.page, address);
    await other.context.close();
    await waitForMails(address, CONFIRM_SUBJECT);

    const listed = await row(page, address, 'unconfirmed');
    await expect(listed.locator('[data-testid="user-roles"]')).toHaveText(/^\s*User\s*$/);

    await openUser(page, address, 'unconfirmed');
    await clickAction(page, 'Resend confirmation email');
    await expectFlash(page, 'success', `Sent a confirmation email to ${address}.`);
    await waitForMails(address, CONFIRM_SUBJECT, 2);

    await clickAction(page, 'Mark email confirmed');
    await expectFlash(page, 'success', 'Email marked as confirmed.');
    expect(await status(page)).toBe('Active');
  });

  test('lock refuses sign-in until unlocked; sign out everywhere', async ({ page, browser, baseURL }) => {
    const address = await activeUser(page, browser, baseURL, 'lock');

    await openUser(page, address);
    await clickAction(page, 'Lock');
    await expectFlash(page, 'success', 'Account locked.');
    expect(await status(page)).toBe('Locked');

    const other = await anonymous(browser, baseURL);
    await submitLogin(other.page, address);
    await expect(other.page).toHaveURL(/\/Identity\/Account\/Lockout/);

    await clickAction(page, 'Unlock');
    await expectFlash(page, 'success', 'Account unlocked.');
    expect(await status(page)).toBe('Active');
    await login(other.page, address);
    await other.context.close();

    await clickAction(page, 'Sign out everywhere');
    await expectFlash(page, 'success', 'signed out of every session');
  });

  test('delete (soft) → hidden → restore → delete → delete permanently frees the email', async ({ page, browser, baseURL }) => {
    const address = await activeUser(page, browser, baseURL, 'delete');

    await openUser(page, address);
    await page.locator('#user-delete').click();
    await confirmModal(page, 'not-my-password');
    await expectFlash(page, 'danger', 'Your password is incorrect.');
    await page.locator('#user-delete').click();
    await confirmModal(page, ADMIN_PASSWORD);
    await expectFlash(page, 'success', 'User deleted.');
    expect(await status(page)).toBe('Deleted');

    await expect(await row(page, address)).toHaveCount(0);
    const other = await anonymous(browser, baseURL);
    await submitLogin(other.page, address);
    await expect(other.page).toHaveURL(/\/Identity\/Account\/Lockout/);
    await other.context.close();

    await openUser(page, address, 'deleted');
    await page.locator('[data-testid="user-danger-zone"]').getByRole('button', { name: 'Restore' }).click();
    await expectFlash(page, 'success', 'User restored.');
    expect(await status(page)).toBe('Active');

    await page.locator('#user-delete').click();
    await confirmModal(page, ADMIN_PASSWORD);
    await page.locator('#user-purge').click();
    await confirmModal(page, ADMIN_PASSWORD);
    await expectFlash(page, 'success', 'User permanently deleted.');
    await expect(page).toHaveURL(/\/wadmin\/users$/);
    await expect(await row(page, address, 'deleted')).toHaveCount(0);

    await invite(page, address);
  });

  test('safeguards: no self-lock or self-delete, and Admin stays on your own account', async ({ page }) => {
    await (await adminRow(page)).locator('a.admin-list-title').click();
    await expect(page.locator('[data-testid="user-detail"]')).toHaveAttribute('data-user-email', ADMIN_EMAIL);
    await expect(page.locator('[data-testid="user-detail"] .tag', { hasText: 'You' })).toBeVisible();
    await expect(page.locator('[data-testid="user-security-actions"]').getByRole('button', { name: 'Lock', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-testid="user-danger-zone"]')).toHaveCount(0);

    const roles = page.locator('[data-testid="user-roles-form"]');
    await roles.locator('input[value="Admin"]').uncheck();
    await roles.locator('#roles-save').click();
    await expectFlash(page, 'danger', "You can't remove the Admin role from your own account.");
    await expect(roles.locator('input[value="Admin"]')).toBeChecked();
  });

  test('an unknown user id shows a not-found notice; the user widgets are admin-only', async ({ page, browser, baseURL }) => {
    await page.goto(`${USERS}/edit/00000000-0000-0000-0000-000000000001`);
    await expect(page.locator('[data-testid="user-not-found"]')).toBeVisible();
    await expect(page.locator('[data-testid="user-roles-widget"]')).toHaveCount(0);

    const other = await anonymous(browser, baseURL);
    await other.page.goto(USERS);
    await expect(other.page).toHaveURL(/\/Identity\/Account\/Login/);
    await other.context.close();
  });
});

test.describe('signed in as a plain user', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the Users and Roles pages are not available to a non-Admin', async ({ page, browser, baseURL }) => {
    // Invite and accept as the admin, then sign in as the new (User-role) account.
    const admin = await browser.newContext({ baseURL, storageState: ADMIN_STATE });
    const adminPage = await admin.newPage();
    const address = await activeUser(adminPage, browser, baseURL, 'plain');
    await admin.close();

    await login(page, address);
    await expectSignedIn(page);
    for (const url of [USERS, ROLES]) {
      const response = await page.goto(url);
      expect(page.url().includes('/Identity/Account/AccessDenied') || response?.status() === 403, url).toBeTruthy();
    }
  });
});
