import { expect, request as playwrightRequest, test } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';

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
});
