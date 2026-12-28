import { expect, test, type Browser, type Page } from '@playwright/test';

import { expectSignedIn, newUser, submitLogin, userIdOf } from '../support/account';
import { McpClient } from '../support/mcp';
import { on, WEB } from '../support/sites';
import { totp } from '../support/totp';

// Two-factor sign-in with an authenticator app: the codes are computed here from the key the page shows.

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: WEB, storageState: { cookies: [], origins: [] } });
  return context.newPage();
}

/** Turns two-factor sign-in on; returns the authenticator key and the recovery codes. */
async function enable(page: Page): Promise<{ key: string; codes: string[] }> {
  await page.goto('/Identity/Account/Manage/TwoFactorAuthentication');
  await page.locator('#enable-authenticator').click();
  const key = await page.locator('#shared-key').inputValue();
  await expect(page.locator('main svg').first()).toBeVisible();

  const code = page.locator('input[name="Input.Code"]');
  await code.fill(totp(key) === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.locator('main')).toContainText('Verification code is invalid');
  await code.fill(totp(key));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.locator('.recovery-code').first()).toBeVisible();
  return { key, codes: await page.locator('.recovery-code').allTextContents() };
}

test('signing in asks for a code, or takes a recovery code once; turning it off ends that', async ({ browser }) => {
  test.setTimeout(90_000);
  const { page, email } = await newUser(browser);
  const { key, codes } = await enable(page);
  expect(codes).toHaveLength(10);

  const byCode = await freshPage(browser);
  await submitLogin(byCode, email);
  await expect(byCode).toHaveURL(/\/LoginWith2fa/);
  // The password alone signs nobody in.
  await byCode.goto('/Identity/Account/Manage');
  await expect(byCode).toHaveURL(/\/Identity\/Account\/Login/);
  await submitLogin(byCode, email);
  await byCode.locator('input[name="Input.TwoFactorCode"]').fill(totp(key));
  await byCode.getByRole('button', { name: 'Log in', exact: true }).click();
  await byCode.waitForURL((url) => !url.pathname.includes('Login'));
  await expectSignedIn(byCode);

  const useRecoveryCode = async (code: string) => {
    const other = await freshPage(browser);
    await submitLogin(other, email);
    await other.locator('#recovery-code-login').click();
    await other.locator('input[name="Input.RecoveryCode"]').fill(code);
    await other.getByRole('button', { name: 'Log in', exact: true }).click();
    return other;
  };
  const byRecovery = await useRecoveryCode(codes[0]);
  await byRecovery.waitForURL((url) => !url.pathname.includes('Login'));
  await expectSignedIn(byRecovery);
  const again = await useRecoveryCode(codes[0]);
  await expect(again.locator('body')).toContainText('Invalid recovery code');

  await page.goto('/Identity/Account/Manage/Disable2fa');
  await page.getByRole('button', { name: /Disable/ }).click();
  await expect(page).toHaveURL(/TwoFactorAuthentication/);
  const plain = await freshPage(browser);
  await submitLogin(plain, email);
  await plain.waitForURL((url) => !url.pathname.includes('Login'));
  await expectSignedIn(plain);
  await Promise.all([page, byCode, byRecovery, again, plain].map((p) => p.context().close()));
});

test('an admin resets the two-factor sign-in of a user who lost their phone', async ({ browser }) => {
  const web = await on('localhost');
  const mcp = await new McpClient(web).open();
  const { page, email } = await newUser(browser);
  await enable(page);
  const userId = await userIdOf(mcp, email);
  expect((await mcp.call('get_user', { userId })).twoFactorEnabled).toBe(true);
  await mcp.call('reset_user_2fa', { userId });
  expect((await mcp.call('get_user', { userId })).twoFactorEnabled).toBe(false);

  const plain = await freshPage(browser);
  await submitLogin(plain, email);
  await plain.waitForURL((url) => !url.pathname.includes('Login'));
  await expectSignedIn(plain);
  await Promise.all([page.context().close(), plain.context().close(), web.dispose()]);
});
