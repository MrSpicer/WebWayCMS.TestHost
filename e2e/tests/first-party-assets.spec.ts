import { expect, test, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';

// The admin and the Identity pages load nothing from a public CDN but the rich text editor, and break no CSP rule: a
// visitor's address goes to nobody else, and a blocked script would leave a screen half working.
const ALLOWED_HOSTS = [new URL(process.env.BASE_URL ?? 'http://localhost:45847').host, 'cdn.ckeditor.com'];

async function visit(page: Page, paths: string[]): Promise<void> {
  const problems: string[] = [];
  let path = '';
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !ALLOWED_HOSTS.includes(url.host)) problems.push(`${path}: requested ${url.host}`);
  });
  page.on('console', (message) => {
    if (/Content Security Policy/i.test(message.text())) problems.push(`${path}: ${message.text()}`);
  });
  for (path of paths) {
    await open(page, path);
    await page.waitForLoadState('load');
  }
  expect(problems).toEqual([]);
}

test('signed-out Identity pages', async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  await visit(await context.newPage(), ['Login', 'Register', 'ForgotPassword', 'ResendEmailConfirmation'].map((p) => `/Identity/Account/${p}`));
  await context.close();
});

test.describe('signed in', () => {
  test.use({ storageState: ADMIN_STATE });

  test('account pages', async ({ page }) => {
    await visit(page, ['', '/Email', '/ChangePassword', '/TwoFactorAuthentication', '/PersonalData', '/DeletePersonalData'].map((p) => `/Identity/Account/Manage${p}`));
  });

  test('admin screens', async ({ page }) => {
    await visit(page, ['', '/pages', '/pages/create', '/contentblocks', '/users', '/roles', '/logs', '/recycle-bin'].map((p) => `/wadmin${p}`));
  });
});
