import { expect, test, type Page } from '@playwright/test';

import { expectSignedIn, newUser, userIdOf } from '../support/account';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// Passkeys with Chromium's virtual authenticator, which answers the browser's prompts as a device would.

async function withAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    },
  });
}

async function addPasskey(page: Page): Promise<void> {
  await page.goto('/Identity/Account/Manage/Passkeys');
  await expect(page.getByText('You have no passkeys yet.')).toBeVisible();
  await page.locator('#passkey-add-button').click();
  await expect(page.locator('main tbody tr')).toHaveCount(1);
}

test('a passkey is added, renamed, signs its owner in without a password, and is removed', async ({ browser }) => {
  test.setTimeout(60_000);
  const { page } = await newUser(browser);
  await withAuthenticator(page);
  await addPasskey(page);
  const name = page.getByLabel('Passkey name');
  await name.fill('Field laptop');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(name).toHaveValue('Field laptop');

  const signIn = async () => {
    await page.context().clearCookies();
    await page.goto('/Identity/Account/Login');
    await page.locator('#passkey-login-button').click();
  };
  await signIn();
  await page.waitForURL((url) => !url.pathname.includes('/Login'));
  await expectSignedIn(page);

  await page.goto('/Identity/Account/Manage/Passkeys');
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('You have no passkeys yet.')).toBeVisible();
  await signIn();
  await expect(page.locator('#passkey-login-status')).not.toBeEmpty();
  await expect(page).toHaveURL(/\/Login/);
  await page.context().close();
});

test('an admin removes every passkey of a user', async ({ browser }) => {
  const web = await on('localhost');
  const mcp = await new McpClient(web).open();
  const { page, email } = await newUser(browser);
  await withAuthenticator(page);
  await addPasskey(page);
  const userId = await userIdOf(mcp, email);
  expect((await mcp.call('get_user', { userId })).passkeyCount).toBe(1);
  await mcp.call('remove_user_passkeys', { userId });
  expect((await mcp.call('get_user', { userId })).passkeyCount).toBe(0);
  await Promise.all([page.context().close(), web.dispose()]);
});
