import { expect, request as playwrightRequest, test } from '@playwright/test';

import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

// Content variants (phase 8): publishing the French page variant must not disturb the default (English) version, and
// the rendering-only host must serve the French variant after the admin host publishes it. The test restores the
// seeded French title, so the suite stays re-runnable on one stack.

const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';
const FRENCH_TITLE = 'Test FAQ (Français)';

test.describe.configure({ mode: 'serial' });

test('publishing the French variant leaves the default version live and untouched', async ({ page, request }) => {
  const mcp = await new McpClient(request).open();
  const pages = await mcp.call('list_content', { contentType: 'pages' });
  const faqTest = pages.items.find((p: { title: string }) => p.title === 'FAQ Test');
  expect(faqTest, 'seeded FAQ Test page').toBeTruthy();

  const before = await mcp.call('get_content_state', { contentType: 'pages', nodeId: faqTest.id });
  expect(before.isPublished).toBe(true);
  expect(before.variants.some((v: { culture: string; isPublished: boolean }) => v.culture === 'fr-ca' && v.isPublished)).toBe(true);

  const marker = `E2E FR ${Date.now()}`;
  try {
    // Edit the French variant only: the French draft is pending, the default version is not.
    await mcp.call('update_content', {
      contentType: 'pages',
      id: faqTest.id,
      culture: 'fr-ca',
      fields: { title: marker },
    });
    const pending = await mcp.call('get_content_state', { contentType: 'pages', nodeId: faqTest.id, culture: 'fr-ca' });
    expect(pending.hasDraft).toBe(true);

    await mcp.call('publish_content', { contentType: 'pages', nodeId: faqTest.id, culture: 'fr-ca' });

    await open(page, '/fr-ca/faq-test');
    await expect(page).toHaveTitle(new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await open(page, '/faq-test');
    await expect(page).toHaveTitle(/FAQ Test/);
    await expect(page).not.toHaveTitle(new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    const after = await mcp.call('get_content_state', { contentType: 'pages', nodeId: faqTest.id });
    expect(after.isPublished).toBe(true);
    expect(after.currentVersionNumber).toBe(before.currentVersionNumber);

    // The rendering-only host sees the French publish within its generation poll.
    const rendering = await playwrightRequest.newContext({ baseURL: RENDERING_URL });
    try {
      await expect.poll(
        async () => (await (await rendering.get('/fr-ca/faq-test')).text()).includes(marker),
        { timeout: 20_000 },
      ).toBe(true);
      const english = await (await rendering.get('/faq-test')).text();
      expect(english).not.toContain(marker);
    } finally {
      await rendering.dispose();
    }
  } finally {
    // Restore the seeded French title (and publish it), so a re-run starts from the same content.
    await mcp.call('update_content', {
      contentType: 'pages',
      id: faqTest.id,
      culture: 'fr-ca',
      fields: { title: FRENCH_TITLE },
    });
    await mcp.call('publish_content', { contentType: 'pages', nodeId: faqTest.id, culture: 'fr-ca' });
  }
});
