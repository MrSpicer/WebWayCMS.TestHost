import { expect, type Browser, type Page } from '@playwright/test';

import { linkFrom, waitForMails } from './mail';
import type { McpClient } from './mcp';
import { WEB } from './sites';

/** Meets the CMS password policy: 12+ characters with upper, lower, digit and symbol. */
export const PASSWORD = 'E2e-Account-Pass1!';

/**
 * A fresh address per test, so the suite re-runs against the same stack (registered users are left in
 * the database) and each test finds only its own mail in smtp4dev.
 */
export function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

/** Registers `email` and asserts the "check your email" confirmation page. */
export async function register(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/Identity/Account/Register');
  await page.locator('input[name="Input.Email"]').fill(email);
  await page.locator('input[name="Input.Password"]').fill(password);
  await page.locator('input[name="Input.ConfirmPassword"]').fill(password);
  await page.locator('#registerSubmit').click();
  await expect(page).toHaveURL(/\/Identity\/Account\/RegisterConfirmation/);
  await expect(page.getByText('Please check your email to confirm your account.')).toBeVisible();
}

/** Submits the login form; the caller asserts the outcome. */
export async function submitLogin(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/Identity/Account/Login');
  await page.locator('input[name="Input.Email"]').fill(email);
  await page.locator('input[name="Input.Password"]').fill(password);
  await page.locator('#login-submit').click();
}

/** Logs in and asserts the session works: the account's Manage profile page opens. */
export async function login(page: Page, email: string, password = PASSWORD): Promise<void> {
  await submitLogin(page, email, password);
  await page.waitForURL((url) => !url.pathname.startsWith('/Identity/Account/Login'));
  await expectSignedIn(page);
}

export async function expectSignedIn(page: Page): Promise<void> {
  const response = await page.goto('/Identity/Account/Manage');
  expect(response?.status(), 'Manage page status').toBe(200);
  await expect(page).toHaveURL(/\/Identity\/Account\/Manage/);
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
}

/** Opens an email confirmation link and asserts it confirmed the address. */
export async function confirm(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page.getByText('Thank you for confirming your email.')).toBeVisible();
}

/** The id of the user with an email address. */
export async function userIdOf(mcp: McpClient, email: string): Promise<string> {
  for (let skip = 0; ; skip += 200) {
    const users = await mcp.call('list_users', { skip, take: 200 });
    const user = users.items.find((u: { email: string }) => u.email.toLowerCase() === email.toLowerCase());
    if (user) return user.userId;
    if (skip + 200 >= users.total) throw new Error(`user ${email} not listed`);
  }
}

/** A newly registered, confirmed user, signed in on a context of its own (Magazine). */
export async function newUser(browser: Browser): Promise<{ page: Page; email: string }> {
  const context = await browser.newContext({ baseURL: WEB, storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const email = uniqueEmail();
  await register(page, email);
  await confirm(page, await linkFrom((await waitForMails(email, 'Confirm your email'))[0]));
  await login(page, email);
  return { page, email };
}

/** A newly registered, confirmed user with `role`, signed in on a context of its own. */
export async function signedInAs(browser: Browser, mcp: McpClient, role: string, email = uniqueEmail()): Promise<Page> {
  const context = await browser.newContext({
    baseURL: WEB,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await register(page, email);
  await confirm(page, await linkFrom((await waitForMails(email, 'Confirm your email'))[0]));
  await mcp.call('set_user_roles', { userId: await userIdOf(mcp, email), roles: [role] });
  await login(page, email);
  return page;
}

/** Creates a personal access token on the signed-in user's account page: for every site and with full access unless told otherwise. */
export async function createToken(page: Page, name: string, limits: { site?: string; readOnly?: boolean } = {}): Promise<string> {
  await page.goto('/Identity/Account/Manage/ApiTokens');
  await page.locator('input[name="Name"]').fill(name);
  if (limits.readOnly) await page.getByLabel('Read only', { exact: true }).check();
  if (limits.site) await page.getByTestId('token-sites').getByLabel(limits.site).check();
  await page.getByRole('button', { name: 'Create token' }).click();
  return page.locator('#api-token-value').inputValue();
}
