import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type { SiteKey } from './sites';

/**
 * The seeded fixtures, read straight from the files the TestHost boots with, so content strings are
 * never duplicated in the specs. Expected orders and counts stay as literals in the specs: those are
 * the rendering rules under test.
 */

const hostRoot = path.join(__dirname, '..', '..');

interface SeedItem {
  id: string;
  contentType: string;
  culture?: string;
  publish?: boolean;
  fields: Record<string, unknown>;
}

export interface SeedFaq {
  slug: string;
  title: string;
  question: string;
  answer: string;
  rating: number;
  published: boolean;
  /** Slug of the FAQ's topic (its `faqTopicId` containment), or '' when it has none. */
  topic: string;
}

export interface SeedFaqTopic {
  id: string;
  slug: string;
  title: string;
}

export interface SeedPage {
  slug: string;
  title: string;
  config: Record<string, unknown>;
}

/** One site's seeded content in its default language: contentseed/{site}-*.json, and the embedded FAQs for the shop. */
export class SiteSeed {
  readonly items: SeedItem[];
  readonly faqTopics: SeedFaqTopic[];
  readonly faqs: SeedFaq[];
  readonly pages: SeedPage[];

  constructor(site: SiteKey) {
    const folder = path.join(hostRoot, 'contentseed');
    const files = readdirSync(folder).filter((f) => f.startsWith(`${site}-`) && f.endsWith('.json')).map((f) => path.join(folder, f));
    if (site === 'shop') files.push(path.join(hostRoot, 'Fixtures', 'faqs.contentseed.json'));
    this.items = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).items as SeedItem[]).filter((i) => !i.culture);

    const of = (type: string) => this.items.filter((i) => i.contentType === type);
    this.faqTopics = of('faqtopics').map((i) => ({ id: i.id, slug: String(i.fields.slug), title: String(i.fields.title) }));
    this.faqs = of('faqs').map((i) => ({
      slug: String(i.fields.slug),
      title: String(i.fields.title),
      question: String(i.fields.question),
      answer: String(i.fields.answer),
      rating: Number(i.fields.helpfulnessRating),
      published: i.publish !== false,
      topic: this.faqTopics.find((t) => `@seed:${t.id}` === i.fields.faqTopicId)?.slug ?? '',
    }));
    this.pages = of('pages').map((i) => ({
      slug: String(i.fields.slug),
      title: String(i.fields.title),
      config: JSON.parse(String(i.fields.configurationJson ?? '{}')),
    }));
  }

  faq(slug: string): SeedFaq {
    return found(this.faqs.find((f) => f.slug === slug), slug);
  }

  page(slug: string): SeedPage {
    return found(this.pages.find((p) => p.slug === slug), slug);
  }

  /** Fields of a seeded content item (content block, image, article list, article) by slug. */
  content(slug: string, type?: string): Record<string, string> {
    const item = this.items.find((i) => i.fields.slug === slug && i.contentType !== 'pages' && (!type || i.contentType === type));
    return found(item, slug).fields as Record<string, string>;
  }
}

function found<T>(item: T | undefined, slug: string): T {
  if (!item) throw new Error(`No seeded item with slug '${slug}'`);
  return item;
}

/** Visible text of a seeded rich-text value (tags stripped). */
export function textOf(html: string): string {
  return html.replace(/<[^>]+>/g, '').trim();
}

/** The seeded image file, its SHA-256 (the media URL's content address) and its PNG dimensions. */
export const testPattern = (() => {
  const bytes = readFileSync(path.join(hostRoot, 'contentseed', 'media', 'test-pattern.png'));
  return {
    bytes,
    hash: createHash('sha256').update(bytes).digest('hex'),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
})();

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
