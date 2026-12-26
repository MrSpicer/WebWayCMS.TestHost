import { expect, request as playwrightRequest, test } from '@playwright/test';

import { McpClient } from '../support/mcp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';
const MINIMAL_URL = process.env.MINIMAL_URL ?? 'http://localhost:45856';

const on = (host: string, baseURL = BASE_URL) => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Host: host } });

test.describe('themes (read-only)', () => {
  test('the second site uses the worked public theme on the admin and rendering hosts; the main site does not', async () => {
    const second = await on('second.localhost');
    const rendered = await on('second.localhost', RENDERING_URL);
    const main = await on('localhost');
    try {
      for (const context of [second, rendered]) {
        const html = await (await context.get('/')).text();
        expect(html).toContain('data-theme="worked"');
        expect(html).toContain('data-theme-page="worked"');
        expect(html).toMatch(/WebWayCMS\.TestHost\.Theme\/css\/theme\.[^"']+\.css/);
      }
      const mainHtml = await (await main.get('/')).text();
      expect(mainHtml).not.toContain('data-theme="worked"');
    } finally {
      await Promise.all([second.dispose(), rendered.dispose(), main.dispose()]);
    }
  });

  test('account pages follow the public theme on the admin host name', async () => {
    const context = await on('admin.second.localhost');
    try {
      const response = await context.get('/Identity/Account/Login');
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toMatch(/WebWayCMS\.TestHost\.Theme\/css\/account\.[^"']+\.css/);
    } finally {
      await context.dispose();
    }
  });

  test('a host with Themes:Ignore=Public renders the same site without its theme', async () => {
    const ignoring = await on('second.localhost', MINIMAL_URL);
    try {
      const response = await ignoring.get('/');
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toContain('Welcome to the second site.');
      expect(html).not.toContain('data-theme="worked"');
      expect(html).not.toContain('data-theme-page="worked"');
    } finally {
      await ignoring.dispose();
    }
  });

  test('theme assets are served from the theme package', async () => {
    const context = await on('second.localhost');
    try {
      const response = await context.get('/_content/WebWayCMS.TestHost.Theme/css/theme.css');
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain('worked');
    } finally {
      await context.dispose();
    }
  });

  test('MCP list_themes reports the installed theme and the site using it', async () => {
    const context = await on('localhost');
    try {
      const mcp = await new McpClient(context).open();
      const themes = await mcp.call('list_themes', {});
      expect(JSON.stringify(themes)).toContain('Worked');
      expect(JSON.stringify(themes)).toContain('Second Site');
    } finally {
      await context.dispose();
    }
  });
});
