import Groq from 'groq-sdk';

import { normalizeCompanyName } from '@/lib/companies';
import { categoryCheck } from '@/lib/product-classes/category-check';
import type { Complete } from '@/lib/product-classes/classify';
import { tokenBudget } from '@/lib/pipeline/compounds';
import { normalizeName } from '@/lib/pubchem';
import { parseJsonReply, quoteOnPage, squash } from '@/lib/research/page-reader';

import { sameSite, splitBudget } from './pages';

/**
 * Read a company's own pages with Groq: its name, a short description, its
 * headquarters, and the products it sells or is developing. Every field and
 * every product needs a quote from the page it came from; anything whose
 * quote isn't on that page is dropped.
 */

const MODEL = 'openai/gpt-oss-120b';
const MAX_PRODUCTS = 30;
/** Prompt and page headers, in tokens, kept out of the page text budget. */
const PROMPT_TOKENS = 900;
const CHARS_PER_TOKEN = 3;

export type SitePage = { url: string; title: string | null; text: string };

export type Evidence = { url: string; quote: string };

export type ProfileFields = {
  name: { value: string; evidence: Evidence } | null;
  description: { value: string; evidence: Evidence } | null;
  headquarters: { value: string; evidence: Evidence } | null;
};

export type FoundProduct = {
  name: string;
  aliases: string[];
  brands: string[];
  /** 'supplier': sold now; 'developer': in development, not yet sold. */
  role: 'supplier' | 'developer';
  evidence: Evidence;
  /** The name reads like a family with a specific word ("marine fatty acids"): a human decides. */
  possibleCategory: boolean;
};

export type SiteReading = {
  profile: ProfileFields;
  products: FoundProduct[];
  /** Families the pages name instead of specific products ("probiotics"): search terms, never products. */
  families: string[];
};

/** Characters of page text one request can carry under the per-minute token limit. */
export function pageTextBudget(): number {
  const budget = tokenBudget();
  const perRequest = Math.floor(budget.maxTokens / 0.4);
  return Math.max(4000, Math.min(24_000, (perRequest - budget.maxTokens - PROMPT_TOKENS) * CHARS_PER_TOKEN));
}

function systemPrompt(withProfile: boolean): string {
  const profile = withProfile
    ? `
- "name": the company's name as the pages write it (no legal suffix needed), with "quote" and "page".
- "description": one or two plain sentences (at most 300 characters) on what the company does and makes, in your words but only from what the pages say, with "quote" (a sentence from the page supporting it) and "page".
- "headquarters": where the company is headquartered, { "city": "...", "country": "...", "quote": "...", "page": n }. Only when a page states it (an address in the footer counts when it is plainly the head office). Otherwise null.`
    : '';
  return `You read pages from a company's website (or pages about the company) and report only what they say.

Return JSON with:${profile}
- "products": the specific products the company itself makes, sells or is developing: ingredients, compounds, proteins, enzymes, cultures and strains, oils, fibers, materials, drug substances. Each: { "name": "<generic name of the substance, e.g. allulose, not a brand>", "aliases": ["<other generic names or abbreviations the page uses>"], "brands": ["<the company's brand names for it>"], "role": "sells" | "developing", "level": "product" | "family", "quote": "<the sentence from the page naming it>", "page": n }. Use "developing" for pipeline, pilot or not-yet-launched products; "sells" when it is on the market. When the page gives only a brand, use the brand as "name" unless the page says what substance it is.
  A product is ONE specific thing: one substance (palmitic acid, cetyl alcohol, 2'-fucosyllactose), one strain (Lactobacillus rhamnosus GG), one protein or enzyme (lactase), or one defined commercial ingredient or brand (a named oil, a named probiotic blend). A family is a name for many products: "fatty acids", "fatty alcohols", "probiotics", "prebiotics", "synbiotics", "enzymes", "protein ingredients", "HMOs", "specialty oils". When the page names specific members of a family, list those members, each with "level": "product". When it names only the family, list the family once with "level": "family" (it is used to search for the specific products, never stored as one). Leave out services, equipment, marketing categories ("texturizing solutions", "specialty food ingredients"), customers' products and other companies' products. At most ${MAX_PRODUCTS}.

Every "quote" must be copied word for word from the page given by "page" (its number). Leave out anything you cannot quote. Respond with ONLY valid JSON.`;
}

/** The pages as numbered excerpts, sharing the request's text budget. */
export function pagesPrompt(companyName: string, pages: SitePage[], totalChars: number): string {
  const allowances = splitBudget(
    pages.map((p) => p.text.length),
    totalChars,
  );
  const blocks = pages.map(
    (p, i) => `[Page ${i + 1}] ${p.url}${p.title ? ` — ${p.title}` : ''}\n${p.text.slice(0, allowances[i])}`,
  );
  return `Company: ${companyName}\n\n${blocks.join('\n\n---\n\n')}`;
}

/**
 * Parse the model's reply, keeping only fields and products whose quote is
 * on the page it cites. A headquarters quote must name its city (or its
 * country when no city is given),
 * and a product's quote must name the product (or one of its names). On a
 * page from another site (a web search result), the quote must also name
 * the company, so other companies' products aren't taken for its own.
 */
export function parseSiteReply(
  text: string,
  pages: SitePage[],
  company: { name: string; website: string | null },
): SiteReading {
  const empty: SiteReading = {
    profile: { name: null, description: null, headquarters: null },
    products: [],
    families: [],
  };
  const reply = parseJsonReply(text);
  if (!reply) return empty;

  const pageFor = (n: unknown): SitePage | null => {
    const i = typeof n === 'number' ? n : Number(n);
    return Number.isInteger(i) && i >= 1 && i <= pages.length ? pages[i - 1] : null;
  };
  const quoted = (v: unknown): { quote: string; page: SitePage } | null => {
    if (!v || typeof v !== 'object') return null;
    const { quote, page: n } = v as Record<string, unknown>;
    const page = pageFor(n);
    if (!page || typeof quote !== 'string' || !quoteOnPage(quote, page.text)) return null;
    return { quote: quote.trim().slice(0, 500), page };
  };
  const str = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null;

  const profile: ProfileFields = {
    name: null,
    description: null,
    headquarters: null,
  };

  const nameField = reply.name;
  const nameValue =
    typeof nameField === 'string'
      ? str(nameField, 100)
      : nameField && typeof nameField === 'object'
        ? str((nameField as Record<string, unknown>).value ?? (nameField as Record<string, unknown>).name, 100)
        : null;
  if (nameValue) {
    // The name has to be written on one of the pages.
    const page = pages.find((p) => squash(p.text).includes(squash(nameValue)));
    if (page)
      profile.name = {
        value: nameValue,
        evidence: { url: page.url, quote: nameValue },
      };
  }

  const description = reply.description;
  if (description && typeof description === 'object') {
    const d = description as Record<string, unknown>;
    const value = str(d.text ?? d.value, 400);
    const q = quoted(d);
    if (value && q)
      profile.description = {
        value,
        evidence: { url: q.page.url, quote: q.quote },
      };
  }

  const hq = reply.headquarters;
  if (hq && typeof hq === 'object') {
    const h = hq as Record<string, unknown>;
    const city = str(h.city, 80);
    const country = str(h.country, 80);
    const q = quoted(h);
    // The city has to be in the quote (the country when no city is given).
    const place = city ?? country;
    const named = q && place && squash(q.quote).includes(squash(place));
    if (q && named) {
      profile.headquarters = {
        value: [city, country].filter(Boolean).join(', '),
        evidence: { url: q.page.url, quote: q.quote },
      };
    }
  }

  const products: FoundProduct[] = [];
  const families: string[] = [];
  const seen = new Set<string>();
  const companyKey = squash(normalizeCompanyName(company.name));
  for (const raw of Array.isArray(reply.products) ? reply.products : []) {
    if (products.length >= MAX_PRODUCTS || !raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const name = str(p.name, 200);
    const q = quoted(p);
    if (!name || !q) continue;
    const list = (v: unknown) =>
      Array.isArray(v)
        ? [...new Set(v.map((x) => str(x, 200)).filter((x): x is string => Boolean(x)))].slice(0, 10)
        : [];
    const aliases = list(p.aliases);
    const brands = list(p.brands);
    const quoteText = squash(q.quote);
    if (![name, ...aliases, ...brands].some((n) => squash(n) && quoteText.includes(squash(n)))) continue;
    const offSite = company.website ? !sameSite(q.page.url, company.website) : false;
    if (offSite && companyKey && !quoteText.includes(companyKey)) continue;
    const key = normalizeName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // A family is never a product: the model's own call, or the word check's.
    const verdict = categoryCheck(name);
    if (p.level === 'family' || verdict === 'category') {
      families.push(name);
      continue;
    }
    products.push({
      name,
      aliases,
      brands,
      role: p.role === 'developing' ? 'developer' : 'supplier',
      evidence: { url: q.page.url, quote: q.quote },
      possibleCategory: verdict === 'possible',
    });
  }
  return { profile, products, families };
}

/**
 * One Groq call over the pages: the profile fields (when `withProfile`)
 * and the products, quote-checked.
 */
export async function readCompanySite(
  company: { name: string; website: string | null },
  pages: SitePage[],
  { withProfile, complete = groqComplete }: { withProfile: boolean; complete?: Complete },
): Promise<SiteReading> {
  if (pages.length === 0)
    return {
      profile: { name: null, description: null, headquarters: null },
      products: [],
      families: [],
    };
  const maxTokens = Math.min(tokenBudget().maxTokens, 4000);
  const reply = await complete(
    systemPrompt(withProfile),
    pagesPrompt(company.name, pages, pageTextBudget()),
    maxTokens,
  );
  return parseSiteReply(reply, pages, company);
}

async function groqComplete(system: string, user: string, maxTokens: number): Promise<string> {
  const client = new Groq({ maxRetries: 6, timeout: 120_000 });
  const response = await client.chat.completions.create({
    model: MODEL,
    max_tokens: maxTokens,
    reasoning_effort: 'low',
    temperature: 0,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  return response.choices[0]?.message?.content ?? '';
}
