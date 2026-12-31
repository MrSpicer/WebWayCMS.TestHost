import { expect, test } from '@playwright/test';

import { register, uniqueEmail, userIdOf } from '../support/account';
import { hrefFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';
import { adminOrigin, on, sites, WEB } from '../support/sites';

// The address of the links that lead to the admin: the shop splits its host names, so its public one serves no /Identity and no
// /mcp. The shop's setting is put back afterwards.
const KEY = 'PublicUrl:AdminBaseUrl';
const RESET = 'Reset Password';
const shop = sites.shop;

test("a split site's account mails and MCP metadata lead to its admin host name", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: adminOrigin(shop) });
  const page = await context.newPage();
  const email = uniqueEmail();
  await register(page, email);
  // Registering mails the first link of an Identity page itself.
  expect((await hrefFrom((await waitForMails(email, 'Confirm your email'))[0])).origin).toBe(`https://${shop.adminHost}`);
  await context.close();
  const api = await on(shop.adminHost);
  const mcp = await new McpClient(api).open();
  const userId = await userIdOf(mcp, email);
  const metadata = async () => (await api.post('/mcp', { data: {} })).headers()['www-authenticate'];
  try {
    await mcp.call('send_password_reset', { userId });
    expect((await hrefFrom((await waitForMails(email, RESET))[0])).origin).toBe(`https://${shop.adminHost}`);
    expect(await metadata()).toContain(`https://${shop.adminHost}/`);
    // The page head keeps the public name.
    expect(await (await api.get('/workshop')).text()).not.toMatch(new RegExp(`rel="canonical" href="https?://${shop.adminHost}`));

    const address = adminOrigin(shop);
    expect(await mcp.call('set_site_setting', { key: KEY, value: address })).toMatchObject({ saved: true });
    await expect.poll(metadata).toContain(`${address}/`);
    await mcp.call('send_password_reset', { userId });
    const link = await hrefFrom((await waitForMails(email, RESET, 2))[0]);
    expect(link.origin).toBe(address);
    expect((await api.get(link.pathname + link.search)).status()).toBe(200);
  } finally {
    await mcp.raw('set_site_setting', { key: KEY, value: '' });
    await api.dispose();
  }
});

test('a site with one host name keeps its own address', async () => {
  const api = await on('localhost');
  try {
    expect((await api.post('/mcp', { data: {} })).headers()['www-authenticate']).toContain(`${new URL(WEB).origin}/`);
  } finally {
    await api.dispose();
  }
});
