import type { SupabaseClient } from '@supabase/supabase-js';
import Groq from 'groq-sdk';

import { findOrCreateCompanies, normalizeCompanyName } from '@/lib/companies';
import type { IntelOrigin } from '@/lib/constants';
import { searchJina } from '@/lib/feed/jina-search';
import { fetchPubChemUses, normalizeName } from '@/lib/pubchem';
import type { Database } from '@/lib/types/database';

import {
  RESEARCH_PROMPT,
  parseCategoryReply,
  parseResearchReply,
  type ApplicationDraft,
  type CompanyDraft,
  type EstimateDraft,
} from './extract';
import { askAboutPage, pageExcerpt } from './page-reader';

/**
 * On-demand market research for one product: market size, suppliers and
 * buyers, and applications, read from the web.
 *
 * Searches market-report press releases (where most published market sizes
 * appear) and the open web, then producer and customer pages. Each page is
 * read once by Groq for all three kinds of finding, and an item is kept
 * only with a quote found on its page. When no market size is published for
 * the product itself, the parent category (e.g. "high-intensity
 * sweeteners") is researched instead and its figures marked category-level.
 * For compounds in PubChem, its "Use and Manufacturing" section adds
 * applications.
 */

/** Web pages read per run, the category fallback included. */
export const MAX_RESEARCH_PAGES = 8;
/** Pages kept in reserve for the category fallback. */
const CATEGORY_PAGES = 2;

const WIRE_SITES = ['globenewswire.com', 'prnewswire.com', 'businesswire.com'];

export type SearchResult = { url: string; content: string | null };
export type SearchFn = (query: string, options: { sites?: string[]; limit: number }) => Promise<SearchResult[]>;

export type ResearchSubject = {
  /** Generic name first, then brands. */
  names: string[];
  description: string | null;
  pubchemCid: number | null;
};

export type ResearchFindings = {
  estimates: (EstimateDraft & { scope: 'product' | 'category'; scopeLabel: string | null })[];
  companies: CompanyDraft[];
  applications: ApplicationDraft[];
  pagesRead: number;
  failures: number;
};

const CATEGORY_PROMPT = `Name the market category a biomanufactured product belongs to, as a market-research firm would title a report (e.g. "high-intensity sweeteners", "human milk oligosaccharides", "industrial enzymes", "alternative dairy proteins"). Return JSON: { "category": string }. Respond with ONLY valid JSON.`;

function defaultSearch(): SearchFn {
  return async (query, { sites, limit }) =>
    (await searchJina(query, { sites, limit, requireDate: false })).results.map((r) => ({
      url: r.url,
      content: r.content,
    }));
}

/** Research a product without touching the database (search and Groq injectable for tests). */
export async function researchProduct(
  subject: ResearchSubject,
  deps: {
    search?: SearchFn;
    client?: Groq;
    pubchemUses?: (cid: number) => Promise<{ text: string; url: string } | null>;
  } = {},
): Promise<ResearchFindings> {
  const search = deps.search ?? defaultSearch();
  const client = deps.client ?? new Groq({ maxRetries: 6, timeout: 120_000 });
  const pubchemUses = deps.pubchemUses ?? fetchPubChemUses;

  const name = subject.names[0];
  const brand = subject.names[1] ?? name;
  const findings: ResearchFindings = { estimates: [], companies: [], applications: [], pagesRead: 0, failures: 0 };
  const visited = new Set<string>();

  const subjectLine = (label: string) =>
    `Subject: ${label}${subject.names.length > 1 ? ` (also called ${subject.names.slice(1, 5).join(', ')})` : ''}`;

  const readPages = async (
    results: SearchResult[],
    budget: number,
    scope: 'product' | 'category',
    label: string,
  ) => {
    for (const result of results) {
      if (findings.pagesRead >= budget) return;
      if (visited.has(result.url)) continue;
      visited.add(result.url);
      findings.pagesRead++;
      if (!result.content) {
        findings.failures++;
        continue;
      }
      try {
        const reply = await askAboutPage(client, RESEARCH_PROMPT, subjectLine(label), {
          url: result.url,
          text: result.content,
        });
        const page = parseResearchReply(reply, pageExcerpt(result.content), result.url);
        findings.estimates.push(...page.estimates.map((e) => ({ ...e, scope, scopeLabel: scope === 'category' ? label : null })));
        // Category pages describe the category, not this product's companies.
        if (scope === 'product') {
          findings.companies.push(...page.companies);
          findings.applications.push(...page.applications);
        }
      } catch {
        findings.failures++;
      }
    }
  };

  const searchSafely = async (query: string, options: { sites?: string[]; limit: number }) => {
    try {
      return await search(query, options);
    } catch {
      findings.failures++;
      return [];
    }
  };

  const productBudget = MAX_RESEARCH_PAGES - CATEGORY_PAGES;
  const queries: [string, { sites?: string[]; limit: number }][] = [
    [`"${name}" market size CAGR`, { sites: WIRE_SITES, limit: 2 }],
    [`"${name}" market size forecast`, { limit: 1 }],
    [`"${brand}" producer OR manufacturer OR supplier`, { limit: 2 }],
    [`"${brand}" partnership OR offtake OR customer`, { limit: 1 }],
  ];
  for (const [query, options] of queries) {
    await readPages(await searchSafely(query, options), productBudget, 'product', name);
  }

  if (!findings.estimates.some((e) => e.scope === 'product')) {
    try {
      const reply = await askAboutPage(client, CATEGORY_PROMPT, `Product: ${subject.names.join(' / ')}`, {
        url: 'n/a',
        text: subject.description ?? '',
      });
      const category = parseCategoryReply(reply);
      if (category) {
        const results = await searchSafely(`"${category}" market size CAGR`, { sites: WIRE_SITES, limit: CATEGORY_PAGES });
        await readPages(results, MAX_RESEARCH_PAGES, 'category', category);
      }
    } catch {
      findings.failures++;
    }
  }

  if (subject.pubchemCid !== null) {
    try {
      const uses = await pubchemUses(subject.pubchemCid);
      if (uses) {
        const reply = await askAboutPage(client, RESEARCH_PROMPT, subjectLine(name), { url: uses.url, text: uses.text });
        findings.applications.push(...parseResearchReply(reply, pageExcerpt(uses.text), uses.url).applications);
      }
    } catch {
      findings.failures++;
    }
  }

  return findings;
}

/**
 * Research a product and save the findings. Researched market estimates
 * replace the previous run's; suppliers, buyers and applications are added
 * (ones already on the page, including manual ones, are kept). Tracks
 * progress in `product_ideas.research_status`; never throws.
 */
export async function runProductResearch(
  supabase: SupabaseClient<Database>,
  productId: string,
): Promise<{ ok: boolean; error: string | null }> {
  const setStatus = (
    fields: Partial<Pick<Database['public']['Tables']['product_ideas']['Update'], 'research_status' | 'research_error' | 'researched_at'>>,
  ) => supabase.from('product_ideas').update(fields).eq('id', productId);

  try {
    const [{ data: product, error }, { data: aliases }] = await Promise.all([
      supabase
        .from('product_ideas')
        .select('id, user_id, name, description, pubchem_cid')
        .eq('id', productId)
        .maybeSingle(),
      supabase.from('product_aliases').select('alias, kind').eq('product_idea_id', productId).eq('kind', 'brand'),
    ]);
    if (error) throw new Error(`Failed to load product: ${error.message}`);
    if (!product) throw new Error('Product not found');

    await setStatus({ research_status: 'running', research_error: null });

    const names = [product.name, ...(aliases ?? []).map((a) => a.alias)];
    const findings = await researchProduct({
      names: [...new Map(names.map((n) => [normalizeName(n), n])).values()],
      description: product.description,
      pubchemCid: product.pubchem_cid,
    });

    await saveFindings(supabase, product.user_id, productId, findings);

    const warning =
      findings.failures > 0 ? `${findings.failures} of ${findings.pagesRead} pages or searches failed` : null;
    await setStatus({ research_status: 'complete', research_error: warning, researched_at: new Date().toISOString() });
    return { ok: true, error: warning };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setStatus({ research_status: 'failed', research_error: message }).then(
      () => {},
      () => {},
    );
    return { ok: false, error: message };
  }
}

async function saveFindings(
  supabase: SupabaseClient<Database>,
  userId: string,
  productId: string,
  findings: ResearchFindings,
): Promise<void> {
  // Estimates: this run's replace the last run's. Duplicate figures from the
  // same page are dropped.
  const { error: clearError } = await supabase.from('market_estimates').delete().eq('product_idea_id', productId);
  if (clearError) throw new Error(`Failed to clear old estimates: ${clearError.message}`);
  const seen = new Set<string>();
  const estimates = findings.estimates.filter((e) => {
    const key = `${e.evidenceUrl}|${e.baseYear}|${e.baseValueUsdM}|${e.forecastYear}|${e.cagrPct}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (estimates.length > 0) {
    const { error } = await supabase.from('market_estimates').insert(
      estimates.map((e) => ({
        product_idea_id: productId,
        scope: e.scope,
        scope_label: e.scopeLabel,
        publisher: e.publisher,
        published_year: e.publishedYear,
        base_year: e.baseYear,
        base_value_usd_m: e.baseValueUsdM,
        forecast_year: e.forecastYear,
        forecast_value_usd_m: e.forecastValueUsdM,
        cagr_pct: e.cagrPct,
        currency_original: e.currency,
        value_original: e.valueOriginal,
        geographies: e.geographies,
        largest_region: e.largestRegion,
        evidence_url: e.evidenceUrl,
        quote: e.quote,
      })),
    );
    if (error) throw new Error(`Failed to save market estimates: ${error.message}`);
  }

  await saveCompanyLinks(
    supabase,
    userId,
    productId,
    findings.companies.map((c) => ({ ...c, sourceId: null, foundBy: 'research' as const })),
  );
  await saveApplications(
    supabase,
    productId,
    findings.applications.map((a) => ({ ...a, sourceId: null, foundBy: 'research' as const })),
  );
}

type CompanyLink = {
  name: string;
  role: CompanyDraft['role'];
  detail: string | null;
  evidenceUrl: string | null;
  sourceId: string | null;
  quote: string | null;
  foundBy: IntelOrigin;
};

/** Link companies to a product, creating companies as needed. Existing links are kept. */
export async function saveCompanyLinks(
  supabase: SupabaseClient<Database>,
  userId: string,
  productId: string,
  links: CompanyLink[],
): Promise<void> {
  if (links.length === 0) return;
  const ids = await findOrCreateCompanies(
    supabase,
    userId,
    links.map((l) => l.name),
  );
  const rows = new Map<string, Database['public']['Tables']['product_companies']['Insert']>();
  for (const link of links) {
    const companyId = ids.get(normalizeCompanyName(link.name));
    if (!companyId) continue;
    const key = `${companyId}|${link.role}`;
    if (rows.has(key)) continue;
    rows.set(key, {
      product_idea_id: productId,
      company_id: companyId,
      role: link.role,
      detail: link.detail,
      source_id: link.sourceId,
      evidence_url: link.evidenceUrl,
      quote: link.quote,
      found_by: link.foundBy,
    });
  }
  if (rows.size === 0) return;
  const { error } = await supabase
    .from('product_companies')
    .upsert([...rows.values()], { onConflict: 'product_idea_id,company_id,role', ignoreDuplicates: true });
  if (error) throw new Error(`Failed to save suppliers and buyers: ${error.message}`);
}

type ApplicationLink = {
  category: ApplicationDraft['category'];
  application: string;
  evidenceUrl: string | null;
  sourceId: string | null;
  quote: string | null;
  foundBy: IntelOrigin;
};

/** Add applications to a product. Existing ones (same normalized text) are kept. */
export async function saveApplications(
  supabase: SupabaseClient<Database>,
  productId: string,
  applications: ApplicationLink[],
): Promise<void> {
  const rows = new Map<string, Database['public']['Tables']['product_applications']['Insert']>();
  for (const a of applications) {
    const key = normalizeName(a.application);
    if (!key || rows.has(key)) continue;
    rows.set(key, {
      product_idea_id: productId,
      category: a.category,
      application: a.application,
      application_normalized: key,
      source_id: a.sourceId,
      evidence_url: a.evidenceUrl,
      quote: a.quote,
      found_by: a.foundBy,
    });
  }
  if (rows.size === 0) return;
  const { error } = await supabase
    .from('product_applications')
    .upsert([...rows.values()], { onConflict: 'product_idea_id,application_normalized', ignoreDuplicates: true });
  if (error) throw new Error(`Failed to save applications: ${error.message}`);
}
