import { expect, request as playwrightRequest, test } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';

// A personal access token limited to one site, from the account page that makes it to the MCP endpoints that check it.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const PAGE = '/Identity/Account/Manage/ApiTokens';

test.use({ storageState: ADMIN_STATE });

async function initialize(host: string, token: string): Promise<number> {
  const context = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: host } });
  const response = await context.post('/mcp', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } } },
  });
  const status = response.status();
  await context.dispose();
  return status;
}

test('a token works on the sites chosen for it, which can be changed', async ({ page }) => {
  const name = `e2e ${Date.now()}`;
  await open(page, PAGE);
  await page.locator('input[name="Name"]').fill(name);
  await page.getByTestId('token-sites').getByLabel('Second Site').check();
  await page.getByRole('button', { name: 'Create token' }).click();
  const token = /"Bearer ([^"]+)"/.exec(await page.locator('body').innerText())?.[1];
  expect(token, 'the new token in the .mcp.json snippet').toBeTruthy();

  const row = page.locator('tr', { hasText: name });
  await expect(row.getByTestId('token-site-list').locator('summary')).toHaveText('Second Site');
  expect(await initialize('admin.second.localhost', token!)).toBe(200);
  expect(await initialize('localhost', token!)).toBe(403);

  await open(page, '/wadmin/apitokens');
  await expect(page.locator('tr', { hasText: name })).toContainText('Second Site');

  // No box ticked: every site.
  await open(page, PAGE);
  await row.locator('summary').click();
  await row.getByLabel('Second Site').uncheck();
  await row.getByRole('button', { name: 'Save sites' }).click();
  await expect(row.getByTestId('token-site-list').locator('summary')).toHaveText('Every site');
  expect(await initialize('localhost', token!)).toBe(200);

  page.on('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Revoke' }).click();
  await expect.poll(() => initialize('localhost', token!)).toBe(401);
});

test('an admin changes the sites of a token', async ({ page }) => {
  const name = `e2e admin ${Date.now()}`;
  await open(page, PAGE);
  await page.locator('input[name="Name"]').fill(name);
  await page.getByRole('button', { name: 'Create token' }).click();
  const token = /"Bearer ([^"]+)"/.exec(await page.locator('body').innerText())?.[1];
  expect(token, 'the new token in the .mcp.json snippet').toBeTruthy();
  expect(await initialize('localhost', token!)).toBe(200);

  await open(page, '/wadmin/apitokens');
  const row = page.locator('tr', { hasText: name });
  const sites = row.getByTestId('token-site-list').locator('summary');
  await expect(sites).toHaveText('Every site');
  await sites.click();
  await row.getByLabel('Second Site').check();
  await row.getByRole('button', { name: 'Save sites' }).click();
  await expect(page.getByText("The token's sites were saved.")).toBeVisible();
  await expect(sites).toHaveText('Second Site');
  expect(await initialize('admin.second.localhost', token!)).toBe(200);
  expect(await initialize('localhost', token!)).toBe(403);

  page.on('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Revoke' }).click();
  await expect.poll(() => initialize('admin.second.localhost', token!)).toBe(401);
});
