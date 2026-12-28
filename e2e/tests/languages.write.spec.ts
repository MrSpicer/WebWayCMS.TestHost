import { expect, request as playwrightRequest, test } from '@playwright/test';

import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { RENDERING } from '../support/sites';

// Publishing the French page variant must not disturb the default (English) version, and
// the rendering-only host must serve the French variant after the admin host publishes it. The test restores the
// seeded French title, so the suite stays re-runnable on one stack.

const FRENCH_TITLE = 'Récits';

test.describe.configure({ mode: 'serial' });

test('publishing the French variant leaves the default version live and untouched', async ({ page, request }) => {
  const mcp = await new McpClient(request).open();
  const pages = await mcp.call('list_content', { contentType: 'pages' });
  const stories = pages.items.find((p: { title: string }) => p.title === 'Stories');
  expect(stories, 'seeded Stories page').toBeTruthy();

  const before = await mcp.call('get_content_state', { contentType: 'pages', nodeId: stories.id });
  expect(before.isPublished).toBe(true);
  expect(before.variants.some((v: { culture: string; isPublished: boolean }) => v.culture === 'fr' && v.isPublished)).toBe(true);

  const marker = `E2E FR ${Date.now()}`;
  try {
    // Edit the French variant only: the French draft is pending, the default version is not.
    await mcp.call('update_content', {
      contentType: 'pages',
      id: stories.id,
      culture: 'fr',
      fields: { title: marker },
    });
    const pending = await mcp.call('get_content_state', { contentType: 'pages', nodeId: stories.id, culture: 'fr' });
    expect(pending.hasDraft).toBe(true);

    await mcp.call('publish_content', { contentType: 'pages', nodeId: stories.id, culture: 'fr' });

    await open(page, '/fr/recits');
    await expect(page).toHaveTitle(new RegExp(marker));
    await open(page, '/stories');
    await expect(page).toHaveTitle(/Stories/);
    await expect(page).not.toHaveTitle(new RegExp(marker));

    const after = await mcp.call('get_content_state', { contentType: 'pages', nodeId: stories.id });
    expect(after.isPublished).toBe(true);
    expect(after.currentVersionNumber).toBe(before.currentVersionNumber);

    // The rendering-only host sees the French publish within its generation poll.
    const rendering = await playwrightRequest.newContext({ baseURL: RENDERING });
    try {
      await expect.poll(
        async () => (await (await rendering.get('/fr/recits')).text()).includes(marker),
        { timeout: 20_000 },
      ).toBe(true);
      const english = await (await rendering.get('/stories')).text();
      expect(english).not.toContain(marker);
    } finally {
      await rendering.dispose();
    }
  } finally {
    // Restore the seeded French title (and publish it), so a re-run starts from the same content.
    await mcp.call('update_content', {
      contentType: 'pages',
      id: stories.id,
      culture: 'fr',
      fields: { title: FRENCH_TITLE },
    });
    await mcp.call('publish_content', { contentType: 'pages', nodeId: stories.id, culture: 'fr' });
  }
});
