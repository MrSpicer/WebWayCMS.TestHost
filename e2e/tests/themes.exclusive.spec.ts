import { expect, test, type APIRequestContext } from '@playwright/test';

import { confirm, login, register, uniqueEmail } from '../support/account';
import { ADMIN_STATE, adminState } from '../support/admin';
import { open } from '../support/helpers';
import { linkFrom, waitForMails } from '../support/mail';
import { McpClient } from '../support/mcp';
import { adminOrigin, on, RENDERING, sites, WEB } from '../support/sites';

// Every test changes the same sites' themes, so they run one after another.
test.describe.configure({ mode: 'default' });
test.use({ storageState: ADMIN_STATE });

const seeded = (site: typeof sites.magazine) => ({ siteId: site.id, publicTheme: site.publicTheme ?? '', adminTheme: site.adminTheme ?? '' });
const themeOf = async (context: APIRequestContext) => /data-theme="([^"]+)"/.exec(await (await context.get('/')).text())?.[1];

/** Runs `body` with the magazine's themes set, and puts the seeded ones back after it. */
async function withThemes(
  themes: { publicTheme: string; adminTheme: string },
  body: (context: APIRequestContext, mcp: McpClient) => Promise<void>,
): Promise<void> {
  const context = await on(sites.magazine.adminHost);
  const mcp = await new McpClient(context).open();
  try {
    await mcp.call('set_site_themes', { siteId: sites.magazine.id, ...themes });
    await body(context, mcp);
  } finally {
    await mcp.raw('set_site_themes', seeded(sites.magazine));
    await context.dispose();
  }
}

test.describe('themes (write)', () => {
  test('public and admin themes change separately, the same theme can be both, and an uninstalled name is refused', async ({ page }) => {
    const [magazine, shop] = [await on(sites.magazine.adminHost), await on(sites.shop.publicHost)];
    const mcp = await new McpClient(magazine).open();
    try {
      // The shop's public theme stays when only its admin theme changes.
      await mcp.call('set_site_themes', { siteId: sites.shop.id, adminTheme: 'Corporate' });
      const themes = await mcp.call('list_themes', {});
      const use = (theme: string) =>
        themes.find((t: { name: string }) => t.name === theme).sites.find((s: { siteName: string }) => s.siteName === sites.shop.name);
      expect(use('Corporate')).toMatchObject({ public: false, admin: true });
      expect(use('Shop')).toMatchObject({ public: true, admin: false });

      // The same theme on both sides of the magazine: the admin's chrome follows it, and so does the public site.
      await open(page, '/wadmin');
      await expect(page.locator('[data-theme-admin]')).toHaveCount(0);
      await mcp.call('set_site_themes', { siteId: sites.magazine.id, publicTheme: 'Corporate', adminTheme: 'Corporate' });
      expect(await themeOf(magazine)).toBe('corporate');
      await open(page, '/wadmin');
      await expect(page.locator('[data-theme-admin="corporate"]')).toBeVisible();
      await expect(page.locator('link[href*="WebWayCMS.TestHost.Theme.Corporate/css/admin"]')).toHaveCount(1);

      // Taking the magazine's themes off leaves the shop's alone.
      await mcp.call('set_site_themes', { siteId: sites.magazine.id, publicTheme: '', adminTheme: '' });
      expect(await themeOf(magazine)).toBeUndefined();
      expect(await themeOf(shop)).toBe('shop');

      // Setting an uninstalled name is refused (a theme whose package was removed is ignored at render time instead).
      const missing = await mcp.raw('set_site_themes', { siteId: sites.shop.id, publicTheme: 'Missing' });
      expect(missing.isError).toBe(true);
      expect(missing.text).toContain("Theme 'Missing' is not installed.");
      // So is a theme for the admin that only supports the public site.
      expect((await mcp.raw('set_site_themes', { siteId: sites.shop.id, adminTheme: 'Shop' })).isError).toBe(true);
    } finally {
      for (const site of [sites.shop, sites.magazine]) await mcp.raw('set_site_themes', seeded(site));
      await Promise.all([magazine.dispose(), shop.dispose()]);
    }
  });

  test('a switch shows on the rendering-only host within its poll', async () => {
    const rendering = await on(sites.magazine.publicHost, RENDERING);
    const theme = () => themeOf(rendering);
    try {
      // The rendering host may still show the theme the test before this one had on for a moment.
      await expect.poll(theme, { timeout: 20_000 }).toBe('magazine');
      await withThemes({ publicTheme: 'Shop', adminTheme: '' }, async () => {
        await expect.poll(theme, { timeout: 20_000 }).toBe('shop');
      });
      await expect.poll(theme, { timeout: 20_000 }).toBe('magazine');
    } finally {
      await rendering.dispose();
    }
  });

  test("the zone editor of a themed page shows the theme's edit views and variants inside an admin without a theme", async ({ browser }) => {
    // The shop's seed names a public theme and no admin theme.
    const api = await on(sites.shop.adminHost);
    const context = await browser.newContext({ baseURL: adminOrigin(sites.shop), storageState: adminState(sites.shop) });
    try {
      const mcp = await new McpClient(api).open();
      const pages = (await mcp.call('list_content', { contentType: 'pages', take: 200 })).items;
      const id = (title: string) => pages.find((p: { title: string }) => p.title === title).id as string;

      const page = await context.newPage();
      await open(page, `/wadmin/contentzones/page/${id('Our Workshop')}`);
      await expect(page.locator('[data-theme-edit="shop"]').first()).toBeVisible();
      await expect(page.locator('[data-theme-admin]')).toHaveCount(0);

      const variants = async () => {
        const zoneId = await page.locator('[data-zone-id]').first().getAttribute('data-zone-id');
        return page.evaluate(async (zone) => {
          const response = await fetch(`/wadmin/widgets/registry/RichText/properties?zoneId=${zone}`);
          return `${response.status} ${await response.text()}`;
        }, zoneId);
      };
      expect(await variants()).toMatch(/^200 .*Callout/s);

      await open(page, `/wadmin/contentzones/page/${id('Dashboard')}`);
      expect(await variants()).toMatch(/^200 (?!.*Callout)/s);
    } finally {
      await Promise.all([context.close(), api.dispose()]);
    }
  });

  test('the preview of a page below /wadmin that was never published uses the admin theme', async ({ page }) => {
    await withThemes({ publicTheme: 'Magazine', adminTheme: 'Corporate' }, async (_, mcp) => {
      const pages = (await mcp.call('list_content', { contentType: 'pages', take: 200 })).items;
      const created = await mcp.call('create_content', {
        contentType: 'pages',
        fields: {
          title: 'E2E Theme Draft', slug: 'e2e-theme-draft', controllerName: 'GenericPage',
          parentNodeId: pages.find((p: { title: string }) => p.title === 'Dashboard').id,
        },
      });
      try {
        await open(page, `/_preview/${created.nodeId}`);
        await expect(page.locator('[data-theme-page="corporate"]')).toHaveCount(1);
      } finally {
        await mcp.call('delete_content', { contentType: 'pages', id: created.nodeId });
      }
    });
  });

  test('an account can be made and signed in to with a public theme on', async ({ browser }) => {
    await withThemes({ publicTheme: 'Corporate', adminTheme: 'Corporate' }, async () => {
      const context = await browser.newContext({ baseURL: WEB, storageState: { cookies: [], origins: [] } });
      try {
        const visitor = await context.newPage();
        const email = uniqueEmail();
        await register(visitor, email);
        await expect(visitor.locator('link[href*="WebWayCMS.TestHost.Theme.Corporate/css/account"]')).toHaveCount(1);
        const [mail] = await waitForMails(email, 'Confirm your email');
        await confirm(visitor, await linkFrom(mail));
        await login(visitor, email);
      } finally {
        await context.close();
      }
    });
  });
});
