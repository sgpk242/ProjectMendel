import type { SupabaseClient } from '@supabase/supabase-js';

import { normalizeCompanyName } from '@/lib/companies';
import { searchJina } from '@/lib/feed/jina-search';
import { findNewsroom } from '@/lib/feed/newsroom';
import {
  classifyIntoClasses,
  type ClassifyItem,
  type ClassResult,
  type Complete,
} from '@/lib/product-classes/classify';
import { decideByTree } from '@/lib/product-classes/decide';
import { loadClassMap, saveModelClasses } from '@/lib/product-classes/store';
import { CLASS_REVIEW_THRESHOLD, type ClassMap } from '@/lib/product-classes/tree';
import { findOrCreateProducts, type Resolve } from '@/lib/product-match';
import { normalizeName, resolveCompounds } from '@/lib/pubchem';
import type { Database, Json } from '@/lib/types/database';

import { readCompanySite, type Evidence, type FoundProduct, type SitePage } from './extract';
import { pickProfilePages, sameSite } from './pages';
import { readSitePage, type ReadPage } from './read';

type Supabase = SupabaseClient<Database>;

/**
 * Build a company's profile from its website, in the background after the
 * company is added (or on Refresh profile):
 * 1. read the homepage and up to 4 of the site's pages (Products, About,
 *    Technology, …), chosen from the homepage's links;
 * 2. one Groq pass for the name, description, headquarters and products,
 *    each kept only with a quote from its page; when the site names no
 *    products, one web search ("<company> products ingredients") and its
 *    top 2 pages;
 * 3. products already in Mendel are linked to the company straight away;
 *    new ones are placed on the product class map: added at ≥ 0.70 in an
 *    existing class, sent to review (Maintenance) at 0.40–0.70 or with a
 *    proposed class, ignored below 0.40;
 * 4. a likely newsroom is suggested (followed only when confirmed).
 * Fields edited by hand are never replaced. Never throws: a failure is
 * recorded on the company (`profile_status 'failed'`, `profile_error`).
 */

export const PROFILE_PAGES = 4;
const SEARCH_PAGES = 2;

/** Per-field evidence on `companies.profile_evidence`. */
export type FieldEvidence = Evidence | { manual: true } | { guessed: true };
export type ProfileEvidence = Partial<Record<'name' | 'description' | 'headquarters', FieldEvidence>>;

export function isManual(e: FieldEvidence | undefined): boolean {
  return Boolean(e && 'manual' in e && e.manual);
}

export type ProfileDeps = {
  readPage: (url: string) => Promise<ReadPage>;
  complete?: Complete;
  search: (query: string) => Promise<{ url: string; title: string; content: string | null }[]>;
  classify: (items: ClassifyItem[], map: ClassMap) => Promise<Map<string, ClassResult>>;
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap }>;
  resolve: Resolve;
  suggestNewsroom: (company: { name: string; website: string }) => Promise<string | null>;
  now: () => Date;
};

const defaultDeps: ProfileDeps = {
  readPage: readSitePage,
  search: async (query) =>
    (
      await searchJina(query, {
        limit: 5,
        requireDate: false,
        keepListingPages: true,
      })
    ).results,
  classify: (items, map) => classifyIntoClasses(items, map, 'product'),
  loadClasses: loadClassMap,
  resolve: resolveCompounds,
  suggestNewsroom: async (company) => {
    const found = await findNewsroom(company);
    return (found.find((c) => c.via === 'website') ?? found[0])?.url ?? null;
  },
  now: () => new Date(),
};

export type ProfileOutcome = {
  pagesRead: number;
  searched: boolean;
  linkedExisting: number;
  added: number;
  needReview: number;
  ignored: number;
  /** Family names skipped as products ("probiotics"), by the extraction, the word check or the class tree. */
  families: string[];
  fields: ('name' | 'description' | 'headquarters')[];
  errors: string[];
};

/** "Read 5 pages: description, headquarters. 6 products: 2 already in Mendel, 1 added, 2 for review, 1 not on the class tree." */
export function profileNotes(o: ProfileOutcome): string {
  const parts = [
    `Read ${o.pagesRead} page${o.pagesRead === 1 ? '' : 's'}${o.searched ? ' (plus a web search)' : ''}${o.fields.length ? `: ${o.fields.join(', ')}` : ''}.`,
  ];
  const total = o.linkedExisting + o.added + o.needReview + o.ignored;
  if (total === 0) parts.push(o.families.length ? 'No specific products found.' : 'No products found.');
  else {
    const bits = [
      o.linkedExisting ? `${o.linkedExisting} already in Mendel` : '',
      o.added ? `${o.added} added` : '',
      o.needReview ? `${o.needReview} for review on Maintenance` : '',
      o.ignored ? `${o.ignored} not on the class tree (ignored)` : '',
    ].filter(Boolean);
    parts.push(`${total} product${total === 1 ? '' : 's'}: ${bits.join(', ')}.`);
  }
  if (o.families.length) {
    const shown = o.families.slice(0, 5).join(', ');
    parts.push(`Skipped ${o.families.length} famil${o.families.length === 1 ? 'y' : 'ies'} of products (${shown}${o.families.length > 5 ? ', …' : ''}).`);
  }
  if (o.errors.length) parts.push(`Problems: ${o.errors.slice(0, 3).join('; ')}`);
  return parts.join(' ');
}

export async function runCompanyProfile(
  supabase: Supabase,
  userId: string,
  companyId: string,
  overrides: Partial<ProfileDeps> = {},
): Promise<ProfileOutcome | null> {
  const deps = { ...defaultDeps, ...overrides };
  try {
    const { data: company, error } = await supabase
      .from('companies')
      .select('id, name, website, description, headquarters, profile_evidence')
      .eq('id', companyId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(`Failed to load the company: ${error.message}`);
    if (!company) return null;
    if (!company.website) throw new Error('The company has no website to read');
    const website = company.website;

    await supabase.from('companies').update({ profile_status: 'running', profile_error: null }).eq('id', companyId);
    const outcome = await buildProfile(supabase, userId, { ...company, website }, deps);
    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase
      .from('companies')
      .update({
        profile_status: 'failed',
        profile_error: message.slice(0, 1000),
      })
      .eq('id', companyId);
    return null;
  }
}

async function buildProfile(
  supabase: Supabase,
  userId: string,
  company: {
    id: string;
    name: string;
    website: string;
    description: string | null;
    headquarters: string | null;
    profile_evidence: Json;
  },
  deps: ProfileDeps,
): Promise<ProfileOutcome> {
  const nowIso = deps.now().toISOString();
  const outcome: ProfileOutcome = {
    pagesRead: 0,
    searched: false,
    linkedExisting: 0,
    added: 0,
    needReview: 0,
    ignored: 0,
    families: [],
    fields: [],
    errors: [],
  };
  const evidence = (
    company.profile_evidence && typeof company.profile_evidence === 'object' && !Array.isArray(company.profile_evidence)
      ? { ...(company.profile_evidence as ProfileEvidence) }
      : {}
  ) as ProfileEvidence;

  // 1. The homepage, then the pages it links to that describe the company.
  const home = await deps.readPage(company.website);
  const pages: SitePage[] = [home];
  const picked = pickProfilePages(home.url, home.links, PROFILE_PAGES);
  for (const url of picked) {
    try {
      const page = await deps.readPage(url);
      if (!pages.some((p) => p.url === page.url)) pages.push(page);
    } catch (err) {
      outcome.errors.push(`${url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  outcome.pagesRead = pages.length;

  // 2. Profile and products, quote-checked.
  const reading = await readCompanySite(company, pages, {
    withProfile: true,
    complete: deps.complete,
  });
  let products = reading.products;
  // A name guessed from the title ("Home") gives way to the one the pages use.
  const nameGuessed = Boolean(evidence.name && 'guessed' in evidence.name);
  const named = { ...company, name: (nameGuessed && reading.profile.name?.value) || company.name };
  outcome.families.push(...reading.families);
  // No specific products: one web search, led by the families the pages
  // name ("Novonesis probiotics synbiotics products") when they name any.
  if (products.length === 0) {
    outcome.searched = true;
    try {
      const query =
        reading.families.length > 0
          ? `${named.name} ${reading.families.slice(0, 3).join(' ')} products`
          : `${named.name} products ingredients`;
      const results = await deps.search(query);
      // The company's own pages first.
      const ordered = [
        ...results.filter((r) => sameSite(r.url, company.website)),
        ...results.filter((r) => !sameSite(r.url, company.website)),
      ];
      const found: SitePage[] = [];
      for (const r of ordered) {
        if (found.length >= SEARCH_PAGES) break;
        if (pages.some((p) => p.url === r.url)) continue;
        if (r.content && r.content.length >= 500) found.push({ url: r.url, title: r.title, text: r.content });
        else {
          const page = await deps.readPage(r.url).catch(() => null);
          if (page) found.push(page);
        }
      }
      outcome.pagesRead += found.length;
      if (found.length > 0) {
        const searched = await readCompanySite(named, found, { withProfile: false, complete: deps.complete });
        products = searched.products;
        for (const f of searched.families) {
          if (!outcome.families.some((x) => normalizeName(x) === normalizeName(f))) outcome.families.push(f);
        }
      }
    } catch (err) {
      outcome.errors.push(`Web search: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Products onto the company: existing ones linked, new ones by the class tree.
  await placeProducts(supabase, userId, company.id, products, deps, nowIso, outcome);

  // 4. A newsroom to suggest, when none is followed yet.
  let suggestedNewsroom: string | null | undefined;
  const { data: followed } = await supabase
    .from('feed_queries')
    .select('id')
    .eq('company_id', company.id)
    .maybeSingle();
  if (!followed)
    suggestedNewsroom = await deps.suggestNewsroom({ name: company.name, website: company.website }).catch(() => null);

  // A name guessed from the page title gives way to the name the pages use,
  // unless another company already has it.
  const { profile } = reading;
  const nameEvidence = evidence.name;
  if (profile.name && nameEvidence && 'guessed' in nameEvidence) {
    const key = normalizeCompanyName(profile.name.value);
    if (key.length >= 2 && profile.name.value !== company.name) {
      const { error: nameError } = await supabase
        .from('companies')
        .update({
          name: profile.name.value,
          name_normalized: key,
          profile_evidence: {
            ...evidence,
            name: profile.name.evidence,
          } as Json,
        })
        .eq('id', company.id);
      if (!nameError) {
        evidence.name = profile.name.evidence;
        outcome.fields.push('name');
      }
    }
  }

  // Save the fields not edited by hand.
  const update: Database['public']['Tables']['companies']['Update'] = {
    profile_status: 'complete',
    profile_error: null,
    profiled_at: nowIso,
    ...(suggestedNewsroom !== undefined ? { suggested_newsroom_url: suggestedNewsroom } : {}),
  };
  if (profile.description && !isManual(evidence.description)) {
    update.description = profile.description.value;
    evidence.description = profile.description.evidence;
    outcome.fields.push('description');
  }
  if (profile.headquarters && !isManual(evidence.headquarters)) {
    update.headquarters = profile.headquarters.value;
    evidence.headquarters = profile.headquarters.evidence;
    outcome.fields.push('headquarters');
  }
  update.profile_evidence = evidence as Json;
  update.profile_notes = profileNotes(outcome);
  const { error } = await supabase.from('companies').update(update).eq('id', company.id);
  if (error) throw new Error(`Failed to save the profile: ${error.message}`);

  return outcome;
}

/**
 * Link products to the company: a product already in Mendel at once; a new
 * one by the class tree (added and linked, sent to review, or ignored).
 */
async function placeProducts(
  supabase: Supabase,
  userId: string,
  companyId: string,
  products: FoundProduct[],
  deps: ProfileDeps,
  nowIso: string,
  outcome: ProfileOutcome,
): Promise<void> {
  if (products.length === 0) return;
  const toItem = (p: FoundProduct, i: number, create: boolean) => ({
    key: String(i),
    name: p.name,
    aliases: p.aliases,
    brands: p.brands,
    moleculeClass: null,
    create,
  });

  const existing = await findOrCreateProducts(
    supabase,
    userId,
    products.map((p, i) => toItem(p, i, false)),
    deps.resolve,
  );
  const links = new Map<string, Database['public']['Tables']['product_companies']['Insert']>();
  const link = (productId: string, p: FoundProduct) =>
    links.set(`${productId}|${p.role}`, {
      product_idea_id: productId,
      company_id: companyId,
      role: p.role,
      detail: p.role === 'developer' ? 'In development, per the company website' : 'Listed on the company website',
      evidence_url: p.evidence.url,
      quote: p.evidence.quote,
      found_by: 'company_profile',
    });
  for (const [i, p] of products.entries()) {
    const id = existing.get(String(i));
    if (id) {
      link(id, p);
      outcome.linkedExisting++;
    }
  }

  const fresh = products.map((p, i) => ({ p, i })).filter(({ i }) => !existing.has(String(i)));
  if (fresh.length > 0) {
    const { map } = await deps.loadClasses(supabase);
    const classes = await deps.classify(
      fresh.map(({ p, i }) => ({
        key: String(i),
        name: p.name,
        otherNames: [...p.brands, ...p.aliases],
        context: p.evidence.quote,
      })),
      map,
    );
    const toAdd: { p: FoundProduct; i: number; cls: ClassResult }[] = [];
    const reviews: Database['public']['Tables']['company_product_reviews']['Insert'][] = [];
    for (const { p, i } of fresh) {
      const cls = classes.get(String(i)) ?? null;
      const decision = decideByTree(cls);
      if (cls?.isFamily && decision === 'ignore' && cls.confidence >= CLASS_REVIEW_THRESHOLD) {
        outcome.families.push(p.name);
        continue;
      }
      // A name that reads like a family ("marine fatty acids") goes to a human even when the tree is sure.
      if (decision === 'add' && cls && !p.possibleCategory) toAdd.push({ p, i, cls });
      else if ((decision === 'review' || decision === 'add') && cls) {
        reviews.push({
          user_id: userId,
          company_id: companyId,
          product_name: p.name,
          product_name_normalized: normalizeName(p.name),
          aliases: p.aliases,
          brands: p.brands,
          role: p.role,
          class_id: cls.classIds[0] ?? null,
          class_confidence: cls.confidence,
          proposed_class: (cls.proposedClass ?? null) as Json,
          evidence_url: p.evidence.url,
          quote: p.evidence.quote,
          reason: p.possibleCategory ? 'possible_category' : null,
        });
      } else outcome.ignored++;
    }

    if (toAdd.length > 0) {
      const created = await findOrCreateProducts(
        supabase,
        userId,
        toAdd.map(({ p, i }) => toItem(p, i, true)),
        deps.resolve,
      );
      for (const { p, i, cls } of toAdd) {
        const id = created.get(String(i));
        if (!id) {
          outcome.errors.push(`Couldn't save ${p.name}`);
          continue;
        }
        link(id, p);
        outcome.added++;
        try {
          await saveModelClasses(supabase, id, cls, nowIso);
        } catch (err) {
          outcome.errors.push(`${p.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    if (reviews.length > 0) {
      const { error } = await supabase
        .from('company_product_reviews')
        .upsert(reviews, { onConflict: 'company_id,product_name_normalized' });
      if (error) outcome.errors.push(`Saving products for review: ${error.message}`);
      else outcome.needReview += reviews.length;
    }
  }

  if (links.size > 0) {
    const { error } = await supabase.from('product_companies').upsert([...links.values()], {
      onConflict: 'product_idea_id,company_id,role',
      ignoreDuplicates: true,
    });
    if (error) outcome.errors.push(`Saving company links: ${error.message}`);
  }
}
