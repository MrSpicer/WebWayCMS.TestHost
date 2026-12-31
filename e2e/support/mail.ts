import { expect, request } from '@playwright/test';

/** The smtp4dev web UI / REST API of the stack under test (docker-compose.yml publishes it on 45852). */
export const MAIL_API = process.env.SMTP4DEV_URL ?? 'http://localhost:45852';

/** One captured message, as smtp4dev's `GET /api/messages` lists it. */
export interface Mail {
  id: string;
  to: string[];
  subject: string;
  receivedDate: string;
}

/** Every captured message addressed to `to` with `subject`, newest first. */
export async function mailsTo(to: string, subject: string): Promise<Mail[]> {
  const api = await request.newContext({ baseURL: MAIL_API });
  try {
    const response = await api.get('/api/messages', {
      params: { searchTerms: to, pageSize: 50, sortColumn: 'receivedDate', sortIsDescending: true },
    });
    expect(response.status(), 'smtp4dev message list').toBe(200);
    const { results } = (await response.json()) as { results: Mail[] };
    return results
      .filter((m) => m.subject === subject && m.to.some((address) => address.toLowerCase() === to.toLowerCase()))
      .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));
  } finally {
    await api.dispose();
  }
}

/** Waits until at least `count` messages to `to` with `subject` arrived, and returns them, newest first. */
export async function waitForMails(to: string, subject: string, count = 1): Promise<Mail[]> {
  let mails: Mail[] = [];
  await expect
    .poll(async () => (mails = await mailsTo(to, subject)).length, {
      message: `${count} '${subject}' email(s) to ${to}`,
      timeout: 15_000,
    })
    .toBeGreaterThanOrEqual(count);
  return mails;
}

/**
 * The link in a message's HTML body, as a site-relative path + query, so the test follows it on the stack
 * under test whatever host name the CMS put in the absolute URL.
 */
export async function linkFrom(mail: Mail): Promise<string> {
  const url = await hrefFrom(mail);
  return url.pathname + url.search;
}

/** The link in a message's HTML body, with the address the CMS gave it. */
export async function hrefFrom(mail: Mail): Promise<URL> {
  const api = await request.newContext({ baseURL: MAIL_API });
  try {
    const response = await api.get(`/api/messages/${mail.id}/html`);
    expect(response.status(), 'smtp4dev message html').toBe(200);
    const html = await response.text();
    const href = /href=['"]([^'"]+)['"]/.exec(html)?.[1];
    expect(href, `link in '${mail.subject}' email`).toBeTruthy();
    return new URL(decodeEntities(href!));
  } finally {
    await api.dispose();
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
