import { expect, test } from '@playwright/test';

import { adminState } from '../support/admin';
import { open } from '../support/helpers';
import { adminOrigin, allSites } from '../support/sites';

// /wadmin is a seeded page built from the Dashboard widgets. Each shows the site it is opened on. (The Awaiting Review
// widget shows nothing while nothing waits: review.write.)

const words: Record<string, { content: string; actions: string; recent: string }> = {
  'en-us': { content: 'Content', actions: 'Quick Actions', recent: 'Recent Changes' },
  fr: { content: 'Contenu', actions: 'Actions rapides', recent: 'Modifications récentes' },
  es: { content: 'Contenido', actions: 'Acciones rápidas', recent: 'Cambios recientes' },
  'zh-hans': { content: '内容', actions: '快捷操作', recent: '最近更改' },
};

for (const site of allSites) {
  test.describe(site.name, () => {
    test.use({ baseURL: adminOrigin(site), storageState: adminState(site) });

    test('every widget shows this site', async ({ page }) => {
      await open(page, '/wadmin');
      await expect(page.getByTestId('dashboard-site-name')).toContainText(site.name);
      await expect(page.getByTestId('dashboard-site-summary').locator('.title').first()).toHaveText(/^[1-9]\d*$/);
      for (const other of allSites.filter((s) => s !== site)) await expect(page.locator('main')).not.toContainText(other.name);

      // The Pages card counts what the Pages list has.
      const card = page.getByTestId('dashboard-content-types').locator('.box', { has: page.getByRole('link', { name: 'Pages', exact: true }) });
      const count = Number(await card.locator('.title').textContent());
      expect(count).toBeGreaterThan(site.pages.length);
      await expect(page.getByTestId('dashboard-system-types')).toContainText('Widgets');
      await expect(page.getByTestId('dashboard-recent-changes').locator('tbody tr').first()).toBeVisible();
      await page.getByTestId('dashboard-quick-actions').getByRole('link', { name: /New Page$/ }).click();
      await expect(page).toHaveURL(/\/wadmin\/pages\/create/);
    });

    for (const culture of [...site.cultures, ...site.adminCultures].filter((c) => c in words && c !== 'en-us')) {
      test(`the widgets speak ${culture}`, async ({ page }) => {
        // Picking a language only sets this browser context's culture cookie.
        await open(page, '/wadmin');
        await page.locator('#cultureDropdownTrigger').click();
        await page.locator(`#cultureDropdownMenu button[value="${culture}"]`).click();
        await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${culture.slice(0, 2)}`, 'i'));
        const main = page.locator('main');
        for (const text of [words[culture].content, words[culture].actions, words[culture].recent])
          await expect(main).toContainText(text);
        await expect(main).not.toContainText(words['en-us'].recent);
      });
    }
  });
}
