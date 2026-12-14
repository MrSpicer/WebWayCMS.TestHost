import { expect, test } from '@playwright/test';

import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

// Content variants (phase 8): the TestHost seed enables fr-ca, translates the FAQ Test page (published) and one
// article, and adds a French-only widget to the page's Main zone. These specs are read-only; the write spec beside
// them exercises a publish.

test.describe('/fr-ca (content variants)', () => {
  test('the French page variant serves French text and its French-only widget', async ({ page }) => {
    await open(page, '/fr-ca/faq-test');
    await expect(page).toHaveTitle(/Test FAQ \(Français\)/);
    await expect(page.getByText('Contenu français seulement.')).toHaveCount(1);

    // The default page has neither the translated title nor the French-only widget.
    await open(page, '/faq-test');
    await expect(page).toHaveTitle(/FAQ Test/);
    await expect(page).not.toHaveTitle(/Français/);
    await expect(page.getByText('Contenu français seulement.')).toHaveCount(0);
  });

  test('hreflang alternates name every enabled culture and x-default', async ({ page }) => {
    await open(page, '/fr-ca/faq-test');
    const fr = page.locator('link[rel="alternate"][hreflang="fr-ca"]');
    const en = page.locator('link[rel="alternate"][hreflang="en-us"]');
    const xDefault = page.locator('link[rel="alternate"][hreflang="x-default"]');
    await expect(fr).toHaveAttribute('href', /\/fr-ca\/faq-test$/);
    await expect(en).toHaveAttribute('href', /\/faq-test$/);
    await expect(xDefault).toHaveAttribute('href', /\/faq-test$/);
  });

  test('an untranslated page falls back to the default content', async ({ page }) => {
    await open(page, '/fr-ca/zones');
    await expect(page).toHaveTitle(/Zone Showcase/);
    await expect(page.locator('main')).toContainText('Zone Showcase');
  });

  test('a translated article renders in French, and an untranslated sibling falls back', async ({ page }) => {
    await open(page, '/fr-ca/articles-test');
    await expect(page.getByRole('link', { name: 'Premier article traduit' })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Second Seeded Article' })).toHaveCount(1);

    await open(page, '/fr-ca/articles-test/premier-article');
    await expect(page.locator('main .card-content p.title')).toHaveText('Premier article traduit');
    await expect(page.locator('main .card-content')).toContainText('Corps du premier article traduit.');
  });

  test('page history is kept per variant', async ({ request }) => {
    const mcp = await new McpClient(request).open();
    const pages = await mcp.call('list_content', { contentType: 'pages' });
    const faqTest = pages.items.find((p: { title: string }) => p.title === 'FAQ Test');
    expect(faqTest, 'seeded FAQ Test page').toBeTruthy();

    const english = await mcp.call('list_page_history', { pageNodeId: faqTest.id });
    const french = await mcp.call('list_page_history', { pageNodeId: faqTest.id, culture: 'fr-ca' });

    expect(english.pageTitle).toBe('FAQ Test');
    expect(french.pageTitle).toBe('Test FAQ (Français)');
    expect(english.totalCount).toBeGreaterThan(0);
    expect(french.totalCount).toBeGreaterThan(0);
    // The entries themselves differ: the French history is its own publish/change stream.
    const englishIds = new Set(english.entries.map((e: { id: string }) => e.id));
    expect(french.entries.some((e: { id: string }) => !englishIds.has(e.id))).toBe(true);
  });
});
