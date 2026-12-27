import { expect, request as playwrightRequest, test, type APIRequestContext, type Browser } from '@playwright/test';

import { confirm, login, register, uniqueEmail } from '../support/account';
import { linkFrom, MAIL_API, mailsTo, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';

// What belongs to one site only: a role granted there, its settings and its secrets.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const DEFAULT_TENANT = '10000000-0000-4000-8000-000000000001';
const SECOND_SITE = '517e0000-0000-4000-8000-000000000002';

const siteUrl = (host: string) => {
  const url = new URL(BASE_URL);
  url.hostname = host;
  return url.origin;
};

let api: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  mcp = await new McpClient(api).open();
});

test.afterAll(async () => {
  await api.dispose();
});

/** A confirmed user with no role anywhere. */
async function newUser(browser: Browser): Promise<{ email: string; userId: string }> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();
  const email = uniqueEmail();
  await register(page, email);
  await confirm(page, await linkFrom((await waitForMails(email, 'Confirm your email'))[0]));
  await context.close();
  for (let skip = 0; ; skip += 200) {
    const users = await mcp.call('list_users', { skip, take: 200 });
    const found = users.items.find((u: { email: string }) => u.email === email);
    if (found) return { email, userId: found.userId };
    if (skip + 200 >= users.total) throw new Error(`user ${email} not listed`);
  }
}

/** Whether the user, signed in on that host name, gets the admin's page list. */
async function reachesAdmin(browser: Browser, email: string, host: string): Promise<boolean> {
  const context = await browser.newContext({ baseURL: siteUrl(host) });
  try {
    const page = await context.newPage();
    await login(page, email);
    const response = await context.request.get('/wadmin/pages', { maxRedirects: 0 });
    if (response.status() === 200) return true;
    expect(response.status() === 403 || (response.headers().location ?? '').includes('AccessDenied'), `${host}: ${response.status()}`).toBe(true);
    return false;
  } finally {
    await context.close();
  }
}

test("a role granted on a site counts there, one granted on the tenant on the tenant's sites", async ({ browser }) => {
  test.setTimeout(90_000);
  const { email, userId } = await newUser(browser);
  try {
    await mcp.call('set_site_grants', { userId, roles: ['Editor'], scope: 'Site', scopeId: SECOND_SITE });
    expect(await reachesAdmin(browser, email, 'admin.second.localhost')).toBe(true);
    expect(await reachesAdmin(browser, email, 'localhost')).toBe(false);

    await mcp.call('set_site_grants', { userId, roles: [], scope: 'Site', scopeId: SECOND_SITE });
    await mcp.call('set_site_grants', { userId, roles: ['Editor'], scope: 'Tenant', scopeId: DEFAULT_TENANT });
    expect(await reachesAdmin(browser, email, 'admin.second.localhost')).toBe(true);
    expect(await reachesAdmin(browser, email, 'localhost')).toBe(true);
    expect(await reachesAdmin(browser, email, 'tenant.localhost')).toBe(false);
  } finally {
    await mcp.raw('set_site_grants', { userId, roles: [], scope: 'Site', scopeId: SECOND_SITE });
    await mcp.raw('set_site_grants', { userId, roles: [], scope: 'Tenant', scopeId: DEFAULT_TENANT });
  }
});

test('the draft preview answers an editor on the admin name only', async ({ browser }) => {
  test.setTimeout(90_000);
  const { email, userId } = await newUser(browser);
  const context = await browser.newContext({ baseURL: siteUrl('admin.second.localhost') });
  const second = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'admin.second.localhost' } });
  try {
    await mcp.call('set_site_grants', { userId, roles: ['Editor'], scope: 'Site', scopeId: SECOND_SITE });
    const pages = await (await new McpClient(second).open()).call('list_content', { contentType: 'pages' });
    const preview = `/_preview/${pages.items.find((p: { title: string }) => p.title === 'Second Site Only').id}`;
    await login(await context.newPage(), email);
    expect((await context.request.get(preview)).status()).toBe(200);

    // The same session on the public name.
    const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
    const ask = async (host: string) => {
      const as = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: host, Cookie: cookie } });
      const status = (await as.get(preview)).status();
      await as.dispose();
      return status;
    };
    expect(await ask('admin.second.localhost')).toBe(200);
    expect(await ask('second.localhost')).toBe(404);
  } finally {
    await mcp.raw('set_site_grants', { userId, roles: [], scope: 'Site', scopeId: SECOND_SITE });
    await Promise.all([context.close(), second.dispose()]);
  }
});

test("account emails, the CSP and secrets follow the site's own settings", async ({ browser }) => {
  test.setTimeout(90_000);
  const { email } = await newUser(browser);
  const run = Date.now();
  const host = `settings-${run}.localhost`;
  const site = await mcp.call('create_site', { name: `E2E Settings ${run}`, hostnames: [host], hostnameKinds: ['Both'] });
  const set = (key: string, value: string) => mcp.call('set_site_setting', { scopeId: site.id, key, value });
  const context = await browser.newContext({ baseURL: siteUrl(host) });
  try {
    await set('PublicUrl:BaseUrl', 'https://settings.example.test');
    await set('Smtp:FromAddress', `from-${run}@example.test`);
    await set('Csp:Directives:img-src', "'self' https://img.example.test");

    const page = await context.newPage();
    const home = await page.goto('/');
    expect(home!.headers()['content-security-policy']).toContain('https://img.example.test');
    expect((await api.get('/')).headers()['content-security-policy']).not.toContain('https://img.example.test');

    await page.goto('/Identity/Account/ForgotPassword');
    await page.locator('input[name="Input.Email"]').fill(email);
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page).toHaveURL(/ForgotPasswordConfirmation/);
    await waitForMails(email, 'Reset Password');
    const [mail] = await mailsTo(email, 'Reset Password');
    const mails = await playwrightRequest.newContext({ baseURL: MAIL_API });
    expect(await (await mails.get(`/api/messages/${mail.id}/html`)).text()).toContain('https://settings.example.test/Identity/');
    expect(await (await mails.get(`/api/messages/${mail.id}`)).text()).toContain(`from-${run}@example.test`);
    await mails.dispose();

    await set('Smtp:Password', `secret-${run}`);
    const settings = await mcp.call('get_site_settings', { scopeId: site.id });
    expect(JSON.stringify(settings)).not.toContain(`secret-${run}`);
    expect(settings.find((s: { key: string }) => s.key === 'Smtp:Password')).toMatchObject({ isSecret: true, isSet: true, value: null });
  } finally {
    await context.close();
    await mcp.raw('delete_site', { siteId: site.id, deleteContent: true });
  }
});
