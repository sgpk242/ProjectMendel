import type Groq from 'groq-sdk';

import { tokenBudget } from '@/lib/pipeline/compounds';

/**
 * Shared helpers for reading a web page with Groq and keeping only what the
 * page actually says: used by the production-route deep dig and by product
 * research (market size, suppliers and buyers, applications).
 */

const MODEL = 'openai/gpt-oss-120b';
const MAX_PAGE_CHARS = 12_000;

/** Lowercase letters and digits only, single-spaced: for loose text matching. */
export function squash(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * True when the first words of `quote` appear on the page, ignoring case,
 * punctuation and spacing. Models paraphrase the tail of a quote, so only
 * the opening (8 words, at least 15 characters) has to match.
 */
export function quoteOnPage(quote: unknown, pageText: string): boolean {
  if (typeof quote !== 'string') return false;
  const probe = squash(quote).split(' ').slice(0, 8).join(' ');
  return probe.length >= 15 && squash(pageText).includes(probe);
}

/** The JSON object in a model reply (tolerating text around it), or null. */
export function parseJsonReply(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The page text sent to the model, sized to Groq's per-minute token limit. */
export function pageExcerpt(text: string): string {
  return text.slice(0, Math.min(MAX_PAGE_CHARS, tokenBudget().batchChars));
}

/**
 * Ask Groq about one page. Returns the raw reply text; callers parse it and
 * check quotes against `pageExcerpt(text)`.
 */
export async function askAboutPage(
  client: Groq,
  system: string,
  task: string,
  page: { url: string; text: string },
): Promise<string> {
  const response = await client.chat.completions.create({
    model: MODEL,
    max_tokens: Math.min(tokenBudget().maxTokens, 2000),
    reasoning_effort: 'low',
    temperature: 0,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `${task}\n\nPage: ${page.url}\n\n${pageExcerpt(page.text)}` },
    ],
  });
  return response.choices[0]?.message?.content ?? '';
}
