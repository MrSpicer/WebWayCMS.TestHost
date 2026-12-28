import { expect, test } from '@playwright/test';

import { open, zone, zoneItems } from '../support/helpers';
import { SiteSeed, textOf } from '../support/seed';

// The magazine's /news holds an Article widget in List mode with the package's view, /stories one with the theme's Cards
// variant, each over its own list (newest first). A List item owns /{page}/{slug} and renders the article there with
// view.default, or _NotFound for a slug outside its list.
const seed = new SiteSeed('magazine');
const spring = seed.content('spring-issue');
const evening = seed.content('reader-evening');
const stories = ['night-trains-north', 'a-boat-for-one', 'crossing-the-ice-field'].map((slug) => seed.content(slug));

test.describe('/news (the package list view)', () => {
  test('lists the articles newest first with dates, summaries and detail links', async ({ page }) => {
    await open(page, '/news');
    const items = zoneItems(zone(page.locator('main'), 'Main'));
    await expect(items).toHaveCount(1);

    const cards = items.first().locator('.card-content');
    await expect(cards).toHaveCount(2);
    await expect(cards.locator('p.title')).toHaveText([evening.title, spring.title]);
    await expect(cards.locator('p.subtitle')).toHaveText(['April 02, 2026', 'March 20, 2026']);
    await expect(cards.locator('p.subtitle + p')).toHaveText([evening.summary, spring.summary]);
    await expect(cards.nth(0).locator('p.title a')).toHaveAttribute('href', `/news/${evening.slug}`);
    await expect(cards.nth(1).locator('p.title a')).toHaveAttribute('href', `/news/${spring.slug}`);
    // The list view shows no author and no body.
    const listText = await items.first().textContent();
    expect(listText).not.toContain(evening.authorName);
    expect(listText).not.toContain(textOf(evening.body));
  });

  test('a list link navigates to the article detail', async ({ page }) => {
    await open(page, '/news');
    await page.getByRole('link', { name: spring.title }).click();
    await expect(page).toHaveURL(new RegExp(`/news/${spring.slug}$`));
    await expect(page.locator('main .card-content p.title')).toHaveText(spring.title);
  });
});

test.describe('/stories (the theme list variant)', () => {
  test('emits the seeded meta description', async ({ page }) => {
    await open(page, '/stories');
    await expect(page.locator('head meta[name="description"]')).toHaveAttribute('content', 'Every story in Field Notes.');
  });

  test('renders only its own list, as cards', async ({ page }) => {
    await open(page, '/stories');
    const list = page.locator('[data-theme-variant="magazine-cards"]');
    await expect(list.locator('h2')).toHaveText(stories.map((s) => s.title));
    await expect(list.locator('h2 a').first()).toHaveAttribute('href', `/stories/${stories[0].slug}`);
    await expect(page.locator('main')).not.toContainText(spring.title);
  });
});

test.describe('/{page}/{slug} (Article detail on the list item route)', () => {
  for (const [path, article, date] of [
    ['/news', spring, 'March 20, 2026'],
    ['/stories', stories[2], 'January 10, 2026'],
  ] as const) {
    test(`${path} renders ${article.slug} with date, author and HTML body`, async ({ page }) => {
      await open(page, `${path}/${article.slug}`);
      const card = page.locator('main .card-content');
      await expect(card).toHaveCount(1);
      await expect(card.locator('p.title')).toHaveText(article.title);
      await expect(card.locator('p.subtitle')).toHaveText(`${date} · ${article.authorName}`);
      await expect(card.locator('hr + p')).toHaveText(textOf(article.body));
      await expect(card).not.toContainText(article.summary);
      await expect(page.locator(`main a[href^="${path}/"]`)).toHaveCount(0);
    });
  }

  for (const slug of ['nope', stories[0].slug]) {
    test(`a slug outside the list (${slug}) renders the not-found notice`, async ({ page }) => {
      await open(page, `/news/${slug}`);
      await expect(page.locator('main .notification.is-warning')).toHaveText('Article not found.');
      await expect(page.locator('main .card-content')).toHaveCount(0);
    });
  }

  test('a slug failing the inline regex constraint is a 404', async ({ page }) => {
    await open(page, '/news/Not_A_Slug', 404);
  });
});
