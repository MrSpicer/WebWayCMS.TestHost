import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';

// The host on WebWayCMS.Kernel alone (KernelHost/), on a database of its own that no admin host has touched.
const KERNEL_URL = process.env.KERNEL_URL ?? 'http://localhost:45855';

test.describe('kernel-only host', () => {
  let kernel: APIRequestContext;

  test.beforeAll(async () => {
    kernel = await playwrightRequest.newContext({ baseURL: KERNEL_URL });
  });

  test.afterAll(async () => {
    await kernel.dispose();
  });

  test('seeds Home and serves it as a whole page', async () => {
    const home = await kernel.get('/');

    expect(home.status()).toBe(200);
    const html = await home.text();
    expect(html).toContain('<title>Home');
    expect(html).toContain('</html>');
  });

  for (const path of ['/wadmin', '/wadmin/pages', '/Identity/Account/Login', '/_content/WebWayCMS.Admin/js/admin.js']) {
    test(`has no ${path}`, async () => {
      const response = await kernel.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(404);
    });
  }

  test('has no MCP endpoint', async () => {
    // The endpoint takes only POST: a host that has it answers 401 without a token.
    const response = await kernel.post('/mcp', { data: {} });

    expect(response.status()).toBe(404);
  });
});
