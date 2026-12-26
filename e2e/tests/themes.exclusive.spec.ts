import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { confirm, login, register, submitLogin, uniqueEmail } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';
// Credentials match WebWayCMS.TestHost/docker-compose.yml (a throwaway test stack).
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'XKX%aeOtKcte7jBcHn';

// Every test changes the same sites' themes, so they run one after another.
test.describe.configure({ mode: 'default' });

/** Runs `body` with the main site's themes set, and clears them after it. */
async function withMainThemes(
  themes: { publicTheme: string; adminTheme: string },
  body: (context: APIRequestContext, mcp: McpClient) => Promise<void>,
): Promise<void> {
  const context = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'localhost' } });
  const mcp = await new McpClient(context).open();
  const main = (await mcp.call('list_sites', {})).find((s: any) => s.name !== 'Second Site');
  const siteId = main.id ?? main.Id;
  try {
    await mcp.call('set_site_themes', { siteId, ...themes });
    await body(context, mcp);
  } finally {
    await mcp.call('set_site_themes', { siteId, publicTheme: '', adminTheme: '' }).catch(() => {});
    await context.dispose();
  }
}

test.describe('themes (write)', () => {
  test.use({ storageState: ADMIN_STATE });

  test('public and admin themes change separately, the same theme can be both, and an uninstalled name is refused', async ({ page }) => {
    const context = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'localhost' } });
    const secondContext = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'second.localhost' } });
    const mcp = await new McpClient(context).open();
    const sites = await mcp.call('list_sites', {});
    const main = sites.find((s: any) => s.name !== 'Second Site');
    const second = sites.find((s: any) => s.name === 'Second Site');
    const siteId = (site: any) => site.id ?? site.Id;

    try {
      // The seed's public theme on the second site stays when only its admin theme changes.
      await mcp.call('set_site_themes', { siteId: siteId(second), adminTheme: 'Worked' });
      let themes = await mcp.call('list_themes', {});
      const worked = themes.find((t: any) => t.name === 'Worked' || t.Name === 'Worked');
      const secondUse = worked.sites.find((s: any) => s.siteName === 'Second Site' || s.SiteName === 'Second Site');
      expect(secondUse.public ?? secondUse.Public).toBe(true);
      expect(secondUse.admin ?? secondUse.Admin).toBe(true);

      // Same theme on both sides of the main site: admin chrome follows it, public site does too.
      await mcp.call('set_site_themes', { siteId: siteId(main), publicTheme: 'Worked', adminTheme: 'Worked' });
      const mainPage = await context.get('/');
      expect(await mainPage.text()).toContain('data-theme="worked"');
      await open(page, '/wadmin');
      await expect(page.locator('[data-theme-admin="worked"]')).toBeVisible();
      await expect(page.locator('link[href*="WebWayCMS.TestHost.Theme/css/admin"]')).toHaveCount(1);

      // Changing the main site leaves the second alone.
      await mcp.call('set_site_themes', { siteId: siteId(main), publicTheme: '', adminTheme: '' });
      expect(await (await context.get('/')).text()).not.toContain('data-theme="worked"');
      expect(await (await secondContext.get('/')).text()).toContain('data-theme="worked"');

      // Setting an uninstalled name is refused (a theme whose package was removed is ignored at render time instead).
      const missing = await mcp.raw('set_site_themes', { siteId: siteId(second), publicTheme: 'Missing' });
      expect(missing.isError).toBe(true);
      expect(missing.text).toContain("Theme 'Missing' is not installed.");
    } finally {
      await mcp.call('set_site_themes', { siteId: siteId(second), publicTheme: 'Worked', adminTheme: '' }).catch(() => {});
      await mcp.call('set_site_themes', { siteId: siteId(main), publicTheme: '', adminTheme: '' }).catch(() => {});
      await Promise.all([context.dispose(), secondContext.dispose()]);
    }
  });

  test('a switch shows on the rendering-only host within its poll', async () => {
    const rendering = await playwrightRequest.newContext({ baseURL: RENDERING_URL, extraHTTPHeaders: { Host: 'localhost' } });
    const themed = async () => (await (await rendering.get('/')).text()).includes('data-theme="worked"');
    try {
      // The rendering host may still show the theme the test before this one had on for a moment.
      await expect.poll(themed, { timeout: 20_000 }).toBe(false);
      await withMainThemes({ publicTheme: 'Worked', adminTheme: '' }, async () => {
        await expect.poll(themed, { timeout: 20_000 }).toBe(true);
      });
      await expect.poll(themed, { timeout: 20_000 }).toBe(false);
    } finally {
      await rendering.dispose();
    }
  });

  test("the zone editor of a themed page shows the theme's edit views and variants inside an admin without a theme", async ({ browser }) => {
    // The second site's seed names a public theme and no admin theme.
    const api = await playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: 'admin.second.localhost' } });
    const secondAdmin = BASE_URL.replace('localhost', 'admin.second.localhost');
    const context = await browser.newContext({ baseURL: secondAdmin, storageState: { cookies: [], origins: [] } });
    try {
      const mcp = await new McpClient(api).open();
      const pages = (await mcp.call('list_content', { contentType: 'pages', take: 200 })).items;
      const id = async (title: string) => pages.find((p: any) => p.title === title).id as string;

      const page = await context.newPage();
      await submitLogin(page, ADMIN_EMAIL, ADMIN_PASSWORD);
      await page.waitForURL((url) => !url.pathname.startsWith('/Identity/Account/Login'));
      await open(page, `/wadmin/contentzones/page/${await id('Second Site FAQ')}`);
      await expect(page.locator('[data-theme-edit="worked"]').first()).toBeVisible();
      await expect(page.locator('[data-theme-admin="worked"]')).toHaveCount(0);

      const variants = async () => {
        const zoneId = await page.locator('[data-zone-id]').first().getAttribute('data-zone-id');
        return page.evaluate(async (zone) => {
          const response = await fetch(`/wadmin/widgets/registry/RichText/properties?zoneId=${zone}`);
          return `${response.status} ${await response.text()}`;
        }, zoneId);
      };
      expect(await variants()).toMatch(/^200 .*Worked/s);

      await open(page, `/wadmin/contentzones/page/${await id('Dashboard')}`);
      expect(await variants()).toMatch(/^200 (?!.*Worked)/s);
    } finally {
      await Promise.all([context.close(), api.dispose()]);
    }
  });

  test('the preview of a page below /wadmin that was never published uses the admin theme', async ({ page }) => {
    await withMainThemes({ publicTheme: '', adminTheme: 'Worked' }, async (_, mcp) => {
      const admin = (await mcp.call('list_content', { contentType: 'pages', take: 200 })).items.find((p: any) => p.title === 'Dashboard');
      const created = await mcp.call('create_content', {
        contentType: 'pages',
        fields: { title: 'E2E Theme Draft', slug: 'e2e-theme-draft', controllerName: 'GenericPage', parentNodeId: admin.id },
      });
      try {
        await open(page, `/_preview/${created.nodeId}`);
        await expect(page.locator('[data-theme-page="worked"]')).toHaveCount(1);
      } finally {
        await mcp.call('delete_content', { contentType: 'pages', id: created.nodeId });
      }
    });
  });

  test('an account can be made and signed in to with a public theme on', async ({ browser }) => {
    await withMainThemes({ publicTheme: 'Worked', adminTheme: 'Worked' }, async () => {
      const context = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
      try {
        const visitor = await context.newPage();
        const email = uniqueEmail();
        await register(visitor, email);
        await expect(visitor.locator('link[href*="WebWayCMS.TestHost.Theme/css/account"]')).toHaveCount(1);
        const [mail] = await waitForMails(email, 'Confirm your email');
        await confirm(visitor, await linkFrom(mail));
        await login(visitor, email);
      } finally {
        await context.close();
      }
    });
  });
});
