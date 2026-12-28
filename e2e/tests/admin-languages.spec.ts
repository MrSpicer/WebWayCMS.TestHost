import { expect, test, type Page } from '@playwright/test';

import { ADMIN_STATE, adminState } from '../support/admin';
import { open } from '../support/helpers';
import { adminOrigin, publicOrigin, sites } from '../support/sites';

// The admin in other languages: French on the magazine, Spanish and (in the admin only) Chinese on the shop.
// Picking a language only sets this browser context's culture cookie, so these specs change no content.
test.use({ storageState: ADMIN_STATE });

const ON_SHOP = { baseURL: adminOrigin(sites.shop), storageState: adminState(sites.shop) };

const LANGUAGES = [
  { culture: 'fr', lang: /^fr/i, pages: 'Pages', newPage: 'Nouvelle page', ckeditor: 'fr' },
  { culture: 'es', lang: /^es/i, pages: 'Páginas', newPage: 'Nueva página', ckeditor: 'es' },
  { culture: 'zh-hans', lang: /^zh/i, pages: '页面', newPage: '新建页面', ckeditor: 'zh-cn' },
];

/** Picks a language in the admin navbar's dropdown (it submits on change) and waits for the page in it. */
async function pickLanguage(page: Page, culture: string, lang: RegExp): Promise<void> {
  await page.locator('#cultureDropdownTrigger').click();
  await page.locator(`#cultureDropdownMenu button[value="${culture}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

test.describe('admin languages', () => {
  test('every navbar link works in French, then the admin returns to English', async ({ page }) => {
    await open(page, '/wadmin');
    await pickLanguage(page, 'fr', /^fr/i);

    const hrefs = await page.locator('nav.navbar a.navbar-item[href^="/"]').evaluateAll(
      (links) => [...new Set(links.map((a) => a.getAttribute('href')!))]);
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) {
      await open(page, href);
      await expect(page.locator('html'), `lang of ${href}`).toHaveAttribute('lang', /^fr/i);
    }

    await open(page, '/wadmin');
    await pickLanguage(page, 'en-us', /^en/i);
    await expect(page).toHaveTitle('Dashboard');
  });

  test('the French navbar names the translated admin pages', async ({ page }) => {
    await open(page, '/wadmin');
    await pickLanguage(page, 'fr', /^fr/i);
    const navbar = page.locator('nav.navbar');
    for (const name of ['Tableau de bord', 'Utilisateurs', 'Rôles', 'Journaux'])
      await expect(navbar.getByRole('link', { name, exact: true })).toHaveCount(1);
  });

  for (const screen of ['widgets', 'formcomponents', 'pagetypes', 'cmsroutes', 'contentzones', 'contenttypes']) {
    test(`the culture-neutral ${screen} screen keeps the French navbar and the language dropdown`, async ({ page }) => {
      await open(page, `/wadmin/${screen}`);
      await pickLanguage(page, 'fr', /^fr/i);
      await expect(page).toHaveURL(new RegExp(`/wadmin/${screen}$`));

      const navbar = page.locator('nav.navbar');
      for (const name of ['Tableau de bord', 'Utilisateurs', 'Rôles', 'Journaux'])
        await expect(navbar.getByRole('link', { name, exact: true })).toHaveCount(1);
      await expect(page.locator('#cultureDropdownMenu button[aria-current="true"]')).toHaveAttribute('value', 'fr');

      await pickLanguage(page, 'en-us', /^en/i);
      await expect(navbar.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(1);
    });
  }

  test('switching language on a culture-neutral edit form stays on it', async ({ page }) => {
    await open(page, '/wadmin/widgets');
    const href = (await page.locator('a[href*="/wadmin/widgets/edit/"]').first().getAttribute('href'))!;
    await open(page, href);
    await pickLanguage(page, 'fr', /^fr/i);
    await expect(page).toHaveURL(/\/wadmin\/widgets\/edit\//);
  });

  test('the zone editor of an untranslated page offers to translate it', async ({ page }) => {
    await open(page, '/wadmin');
    await pickLanguage(page, 'fr', /^fr/i);
    await open(page, '/wadmin/pages');
    const row = page.locator('tr', { hasText: 'Winter Crossing' });
    await expect(row).toContainText('Non traduit');
    await row.locator('a[href*="/wadmin/contentzones/page/"]').click();

    await expect(page.getByTestId('zone-editor-not-in-variant')).toContainText('Traduisez-la d’abord');
    await page.getByTestId('zone-editor-translate').click();
    await expect(page).toHaveURL(/\/wadmin\/pages\/edit\//);
    await expect(page.locator('input[name="Title"]')).toHaveValue('Winter Crossing');
  });

  test('the French Dashboard counts French articles and the untranslated rest', async ({ page }) => {
    const articles = (p: Page) => p.locator('[data-testid="dashboard-content-types"] .box', {
      has: p.locator('p.heading', { hasText: /^\s*Articles\s*$/ }),
    });

    await open(page, '/wadmin');
    const total = Number(await articles(page).locator('p.title').innerText());
    expect(total, 'seeded articles').toBeGreaterThan(1);

    await pickLanguage(page, 'fr', /^fr/i);
    // One article is translated (contentseed/magazine-fr.json); the rest show as not translated.
    await expect(articles(page).locator('p.title')).toHaveText('1');
    await expect(articles(page)).toContainText(`${total - 1} non traduits`);
  });

  test.describe('on the shop', () => {
    test.use(ON_SHOP);

    test('the zone editor shows the languages as tabs above the segments', async ({ page }) => {
      await open(page, '/wadmin/pages');
      await page.locator('a[href*="/wadmin/contentzones/page/"]').first().click();
      const languages = (await page.locator('.variant-tabs').boundingBox())!;
      const segments = (await page.locator('.variant-pills').boundingBox())!;
      expect(segments.y).toBeGreaterThanOrEqual(languages.y + languages.height);
      await expect(page.locator('.variant-tab[aria-current]')).toHaveCount(1);
      await expect(page.locator('.variant-pill[aria-current]')).toHaveCount(1);
      // A language tab stays in the editor (the navbar's dropdown goes to the version history).
      await page.locator('.variant-tab', { hasText: 'Español' }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', /^es/i);
      await expect(page).toHaveURL(/\/wadmin\/contentzones\/page\//);
    });

    test('an edit form can enter a segment and leave it again', async ({ page }) => {
      await open(page, '/wadmin/pages');
      const row = page.locator('tr', { has: page.locator('a.admin-list-title', { hasText: /^\s*Help\s*$/ }) });
      await open(page, (await row.locator('a[href*="/wadmin/pages/edit/"]').first().getAttribute('href'))!);
      const axis = page.locator('.variant-switcher-axis', { hasText: 'Segment' });
      const options = axis.locator('a.button');
      await expect(options.first()).toHaveAttribute('aria-current', 'true');

      await options.nth(1).click();
      await expect(page).toHaveURL(/[?&]segment=/);
      await expect(axis.locator('a.button').nth(1)).toHaveAttribute('aria-current', 'true');

      await axis.locator('a.button').first().click();
      await expect(page).not.toHaveURL(/[?&]segment=/);
      await expect(axis.locator('a.button').first()).toHaveAttribute('aria-current', 'true');

      // A list never keeps the segment.
      await options.nth(1).click();
      await expect(page).toHaveURL(/[?&]segment=/);
      await page.locator('.admin-page-header .breadcrumb a').first().click();
      await expect(page).toHaveURL(/\/wadmin\/pages$/);
    });

    test('zh-hans works in the admin but is not public', async ({ page, request }) => {
      await open(page, '/wadmin');
      await pickLanguage(page, 'zh-hans', /^zh/i);
      await open(page, '/wadmin/pages');
      await expect(page).toHaveTitle('页面');

      const shop = publicOrigin(sites.shop);
      expect((await request.get(`${shop}/zh-hans/workshop`)).status()).toBe(404);
      const spanish = await (await request.get(`${shop}/es/taller`)).text();
      expect(spanish).toContain('hreflang="es"');
      expect(spanish).not.toContain('hreflang="zh-hans"');
    });
  });

  for (const language of LANGUAGES) {
    test.describe(language.culture, () => {
      if (language.culture !== 'fr') test.use(ON_SHOP);

      test(`admin screens and the rich-text editor speak ${language.culture}`, async ({ page }) => {
        const blocked: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error' && /Content Security Policy|integrity/i.test(message.text()))
            blocked.push(message.text());
        });

        await open(page, '/wadmin');
        await pickLanguage(page, language.culture, language.lang);
        await open(page, '/wadmin/pages');
        await expect(page).toHaveTitle(language.pages);
        await expect(page.locator('h1').first()).toContainText(language.pages);
        await expect(page.locator('.admin-page-header a.button', { hasText: language.newPage })).toHaveCount(1);

        // A form with a rich-text field loads the editor's translation (with SRI) for the same language.
        await open(page, '/wadmin/articles');
        await page.locator('.admin-page-header a.button.is-primary').first().click();
        await expect(page.locator('meta[name="ckeditor-language"]')).toHaveAttribute('content', language.ckeditor);
        await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as {
          CKEDITOR_TRANSLATIONS?: object }).CKEDITOR_TRANSLATIONS ?? {}).length)).toBeGreaterThan(0);
        // The editor itself starts only with a CKEditor licence key (CKEditor:LicenseKey); its toolbar then uses the language.
        if (await page.locator('.ck-editor').count() > 0)
          await expect(page.locator('.ck-toolbar').first()).not.toHaveAttribute('aria-label', /^Editor toolbar$/);

        expect(blocked, 'CSP or integrity errors').toEqual([]);
      });
    });
  }
});
