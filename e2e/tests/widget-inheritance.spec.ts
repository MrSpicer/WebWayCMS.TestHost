import { expect, test, type Page } from '@playwright/test';

import { expectData, open } from '../support/helpers';
import { SiteSeed } from '../support/seed';
import { publicOrigin, sites } from '../support/sites';

const seed = new SiteSeed('shop');
test.use({ baseURL: publicOrigin(sites.shop) });

// /account-guide (GenericPage): a widget dropped into a parent widget's zone shows the parent's related content.
//   Main     Faq (Single, view.WithRelated, FaqId = general-account-page, Topics = General, Billing)
//            -> its Related drop zone:
//                 FaqTopic (List)   TopicIds@inherit = FAQ › Topics   -> every topic of the FAQ
//                 FaqTopic (Single) TopicId@inherit  = FAQ › Topics   -> the first topic's FAQs
// The parent Faq has no inheritance code: on its own /account-guide/{slug} route the children follow the URL's FAQ
// (billing-update-card: Topics = Billing, General) because the framework infers what the parent rendered.

const topicCount = (topicSlug: string) => seed.faqs.filter((f) => f.published && f.topic === topicSlug).length;

function related(page: Page) {
  return page.getByTestId('faq-related');
}

async function listedTopics(page: Page): Promise<(string | null)[]> {
  return related(page).getByTestId('faq-topic-list').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-topic')));
}

test.describe('/account-guide (widgets inherit their parent widget\'s related content)', () => {
  test('a List widget in the drop zone lists all of the FAQ\'s topics, in order', async ({ page }) => {
    await open(page, '/account-guide');
    await expectData(page.getByTestId('faq-detail').first(), { view: 'WithRelated', source: 'config' });
    expect(await listedTopics(page)).toEqual(['general', 'billing']);
  });

  test('a Single widget in the drop zone shows the first related topic', async ({ page }) => {
    await open(page, '/account-guide');
    await expectData(related(page).getByTestId('faq-topic'), {
      topic: 'general',
      'topic-title': 'General',
      'match-count': String(topicCount('general')),
    });
  });

  test('on the parent\'s own {slug} route the children follow the URL\'s FAQ', async ({ page }) => {
    await open(page, '/account-guide/billing-update-card');
    await expectData(page.getByTestId('faq-detail').first(), { source: 'route', slug: 'billing-update-card' });
    expect(await listedTopics(page)).toEqual(['billing', 'general']);
    await expectData(related(page).getByTestId('faq-topic'), { topic: 'billing', 'match-count': String(topicCount('billing')) });
  });

  test('a child\'s own route still wins for that child', async ({ page }) => {
    await open(page, '/account-guide/topics/billing');
    await expectData(page.getByTestId('faq-detail').first(), { source: 'config' });
    expect(await listedTopics(page)).toEqual(['general', 'billing']);
    await expectData(related(page).getByTestId('faq-topic'), { topic: 'billing' });
  });
});
