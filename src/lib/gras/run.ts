import type { SupabaseClient } from '@supabase/supabase-js';

import { findOrCreateCompanies, normalizeCompanyName } from '@/lib/companies';
import { aliasEntries, matchProduct } from '@/lib/compound-names';
import type { MoleculeClass } from '@/lib/constants';
import { saveAliases } from '@/lib/product-aliases';
import { normalizeName, resolveCompounds, type CompoundLookup } from '@/lib/pubchem';
import { loadAll } from '@/lib/supabase/load-all';
import type { Database } from '@/lib/types/database';

import { classifyFamilies, type FamilyNotice, type FamilyResult, type TrackedProduct } from './family';
import { fetchNoticeDetail, fetchNoticeList, grasNoticeUrl, type GrasDetail, type GrasListRow } from './fda';
import { decideNotice, developerDetail } from './match';
import { notifierCompanyKeys, notifierCompanyName } from './notifier';

type Supabase = SupabaseClient<Database>;

/**
 * "Check GRAS notices": read page 1 of FDA's inventory, update the letter
 * of notices seen before, and for each new notice decide (`decideNotice`)
 * whether to record it on a known company, add its company and product
 * (same family as a rated product), or only list it.
 */

export type GrasCheckOutcome = {
  /** Notices on the page. */
  checked: number;
  /** Notices seen for the first time. */
  added: number;
  /** Notices seen before whose FDA letter changed. */
  updated: number;
  linkedCompany: number;
  addedFamily: number;
  notTracked: number;
  /** Family names of 'family' matches, for the result line. */
  families: string[];
  errors: string[];
};

export type GrasDeps = {
  fetchList: () => Promise<GrasListRow[]>;
  fetchDetail: (grn: number) => Promise<GrasDetail>;
  classify: (notices: FamilyNotice[], tracked: TrackedProduct[]) => Promise<Map<number, FamilyResult>>;
  resolve: (supabase: Supabase, compounds: { name: string; aliases: string[] }[]) => Promise<(CompoundLookup | null)[]>;
  now: () => Date;
};

const defaultDeps: GrasDeps = {
  fetchList: fetchNoticeList,
  fetchDetail: fetchNoticeDetail,
  classify: (notices, tracked) => classifyFamilies(notices, tracked),
  resolve: resolveCompounds,
  now: () => new Date(),
};

/** Detail pages fetched at once. */
const DETAIL_CONCURRENCY = 4;

export async function runGrasCheck(
  supabase: Supabase,
  userId: string,
  overrides: Partial<GrasDeps> = {},
): Promise<GrasCheckOutcome> {
  const deps = { ...defaultDeps, ...overrides };
  const outcome: GrasCheckOutcome = {
    checked: 0,
    added: 0,
    updated: 0,
    linkedCompany: 0,
    addedFamily: 0,
    notTracked: 0,
    families: [],
    errors: [],
  };
  const nowIso = deps.now().toISOString();

  const list = await deps.fetchList();
  outcome.checked = list.length;

  // ---- notices seen before: update FDA's letter from the list ----
  const { data: seenRows, error: seenError } = await supabase
    .from('gras_notices')
    .select('id, grn, fda_letter, closure_date, letter_url')
    .eq('user_id', userId)
    .in(
      'grn',
      list.map((r) => r.grn),
    );
  if (seenError) throw new Error(`Failed to load GRAS notices: ${seenError.message}`);
  const seen = new Map((seenRows ?? []).map((r) => [r.grn, r]));

  for (const row of list) {
    const prev = seen.get(row.grn);
    if (!prev) continue;
    if (prev.fda_letter === row.fdaLetter && prev.closure_date === row.closureDate) continue;
    const { error } = await supabase
      .from('gras_notices')
      .update({
        fda_letter: row.fdaLetter,
        closure_date: row.closureDate,
        letter_url: row.letterUrl ?? prev.letter_url,
        updated_at: nowIso,
      })
      .eq('id', prev.id);
    if (error) outcome.errors.push(`GRN ${row.grn}: ${error.message}`);
    else outcome.updated++;
  }

  // ---- new notices: their detail pages ----
  const fresh = list.filter((r) => !seen.has(r.grn));
  if (fresh.length === 0) return outcome;

  const details = new Map<number, GrasDetail>();
  for (let i = 0; i < fresh.length; i += DETAIL_CONCURRENCY) {
    const slice = fresh.slice(i, i + DETAIL_CONCURRENCY);
    const settled = await Promise.allSettled(slice.map((r) => deps.fetchDetail(r.grn)));
    settled.forEach((s, j) => {
      const grn = slice[j].grn;
      // A notice whose page couldn't be read is left for the next check.
      if (s.status === 'fulfilled') details.set(grn, s.value);
      else outcome.errors.push(`GRN ${grn}: ${s.reason instanceof Error ? s.reason.message : String(s.reason)}`);
    });
  }
  const notices = fresh
    .filter((r) => details.has(r.grn))
    .map((r) => {
      const d = details.get(r.grn)!;
      return {
        row: r,
        detail: d,
        substance: d.substance || r.substance,
        notifierName: notifierCompanyName(d.notifier),
      };
    });
  if (notices.length === 0) return outcome;

  // ---- notifier → known company ----
  const companies = await loadAll((from, to) =>
    supabase.from('companies').select('id, name_normalized').eq('user_id', userId).range(from, to),
  );
  const companyByKey = new Map(companies.map((c) => [c.name_normalized, c.id]));
  const knownCompany = (name: string | null) => {
    if (!name) return null;
    for (const key of notifierCompanyKeys(name)) {
      const id = companyByKey.get(key);
      if (id) return id;
    }
    return null;
  };

  // ---- product family (one Groq pass over every new notice) ----
  const rated = await loadAll((from, to) =>
    supabase
      .from('product_ideas')
      .select('id, name, molecule_class, interest_rating')
      .eq('user_id', userId)
      .gte('interest_rating', 1)
      .order('interest_rating', { ascending: false })
      .range(from, to),
  );
  let families = new Map<number, FamilyResult>();
  try {
    families = await deps.classify(
      notices.map((n) => ({ grn: n.row.grn, substance: n.substance, intendedUse: n.detail.intendedUse })),
      rated.map((p) => ({ id: p.id, name: p.name, moleculeClass: p.molecule_class })),
    );
  } catch (err) {
    // Without families, known companies still get their notices; the rest wait as "not tracked".
    outcome.errors.push(`Product families: ${err instanceof Error ? err.message : String(err)}`);
  }

  const decided = notices.map((n) => {
    const companyId = knownCompany(n.notifierName);
    const family = families.get(n.row.grn) ?? null;
    return { ...n, companyId, family, decision: decideNotice(n, companyId, family) };
  });

  // ---- products for matched notices: existing (CID / alias), else created ----
  const matched = decided.filter((d) => d.decision.match !== 'none');
  const productIdByGrn = await findOrCreateProducts(
    supabase,
    userId,
    matched.map((d) => ({
      grn: d.row.grn,
      name: d.decision.productName!,
      substance: d.substance,
      moleculeClass: d.family?.moleculeClass ?? null,
    })),
    deps.resolve,
  );

  // ---- new companies (family matches) ----
  const toCreate = matched.filter((d) => d.decision.createCompany && d.notifierName);
  const createdIds =
    toCreate.length > 0
      ? await findOrCreateCompanies(
          supabase,
          userId,
          toCreate.map((d) => d.notifierName!),
        )
      : new Map<string, string>();
  for (const d of toCreate) {
    d.companyId = createdIds.get(normalizeCompanyName(d.notifierName!)) ?? null;
  }

  // ---- developer links ----
  const links = new Map<string, Database['public']['Tables']['product_companies']['Insert']>();
  for (const d of matched) {
    const productId = productIdByGrn.get(d.row.grn);
    if (!productId || !d.companyId) continue;
    const key = `${productId}|${d.companyId}`;
    if (links.has(key)) continue;
    links.set(key, {
      product_idea_id: productId,
      company_id: d.companyId,
      role: 'developer',
      detail: developerDetail(d.row.grn, d.detail.fdaLetter ?? d.row.fdaLetter, d.detail.intendedUse),
      evidence_url: grasNoticeUrl(d.row.grn),
      found_by: 'gras',
    });
  }
  if (links.size > 0) {
    const { error } = await supabase
      .from('product_companies')
      .upsert([...links.values()], { onConflict: 'product_idea_id,company_id,role', ignoreDuplicates: true });
    if (error) outcome.errors.push(`Saving developers: ${error.message}`);
  }

  // ---- record every new notice ----
  const rows: Database['public']['Tables']['gras_notices']['Insert'][] = decided.map((d) => {
    const productId = d.decision.match === 'none' ? null : (productIdByGrn.get(d.row.grn) ?? null);
    const match = d.decision.match !== 'none' && productId && d.companyId ? d.decision.match : 'none';
    if (match === 'company') outcome.linkedCompany++;
    else if (match === 'family') {
      outcome.addedFamily++;
      if (d.family?.family && !outcome.families.includes(d.family.family)) outcome.families.push(d.family.family);
    } else outcome.notTracked++;
    return {
      user_id: userId,
      grn: d.row.grn,
      substance: d.substance,
      intended_use: d.detail.intendedUse,
      basis: d.detail.basis,
      notifier: d.detail.notifier,
      notifier_address: d.detail.notifierAddress,
      fda_letter: d.detail.fdaLetter ?? d.row.fdaLetter,
      letter_url: d.detail.letterUrl ?? d.row.letterUrl,
      notice_pdf_url: d.detail.noticePdfUrl,
      closure_date: d.detail.closureDate ?? d.row.closureDate,
      match,
      family: d.family?.family ?? null,
      // A known notifier is linked even when no product could be saved.
      company_id: d.companyId,
      product_idea_id: productId,
      first_seen_at: nowIso,
      updated_at: nowIso,
    };
  });
  const { error: insertError } = await supabase
    .from('gras_notices')
    .upsert(rows, { onConflict: 'user_id,grn', ignoreDuplicates: true });
  if (insertError) throw new Error(`Failed to save GRAS notices: ${insertError.message}`);
  outcome.added = rows.length;
  return outcome;
}

type ProductWanted = { grn: number; name: string; substance: string; moleculeClass: MoleculeClass | null };

/**
 * The product each matched notice is about: an existing product with the
 * same PubChem CID or any alias (its short name, or the full GRAS
 * substance), else a new unrated product. Returns GRN → product id.
 */
async function findOrCreateProducts(
  supabase: Supabase,
  userId: string,
  wanted: ProductWanted[],
  resolve: GrasDeps['resolve'],
): Promise<Map<number, string>> {
  const byGrn = new Map<number, string>();
  if (wanted.length === 0) return byGrn;

  const [lookups, products, aliases] = await Promise.all([
    resolve(
      supabase,
      wanted.map((w) => ({ name: w.name, aliases: [] })),
    ),
    loadAll((from, to) =>
      supabase.from('product_ideas').select('id, name, pubchem_cid').eq('user_id', userId).range(from, to),
    ),
    loadAll((from, to) =>
      supabase.from('product_aliases').select('product_idea_id, alias_normalized').eq('user_id', userId).range(from, to),
    ),
  ]);
  const idByCid = new Map<number, string>();
  const idByAlias = new Map<string, string>();
  for (const p of products) {
    if (p.pubchem_cid !== null) idByCid.set(p.pubchem_cid, p.id);
    idByAlias.set(normalizeName(p.name), p.id);
  }
  for (const a of aliases) idByAlias.set(a.alias_normalized, a.product_idea_id);

  const named = (w: ProductWanted) => ({ name: w.name, aliases: w.substance !== w.name ? [w.substance] : [], brands: [] });
  const aliasRows: Parameters<typeof saveAliases>[2] = [];

  for (const [i, w] of wanted.entries()) {
    const lookup = lookups[i];
    let id = matchProduct(named(w), lookup, idByCid, idByAlias);
    if (!id) {
      const { data, error } = await supabase
        .from('product_ideas')
        .insert({
          user_id: userId,
          name: w.name,
          pubchem_cid: lookup?.cid ?? null,
          canonical_name: lookup?.canonicalName ?? null,
          synonyms: lookup?.synonyms ?? [],
          molecule_class: w.moleculeClass,
        })
        .select('id')
        .single();
      if (error || !data) continue; // e.g. a name taken since the aliases were read; left unlinked
      id = data.id;
      if (lookup?.cid != null) idByCid.set(lookup.cid, id);
      for (const synonym of [lookup?.canonicalName, ...(lookup?.synonyms ?? [])]) {
        const normalized = synonym ? normalizeName(synonym) : '';
        if (normalized) aliasRows.push({ productId: id, entry: { alias: synonym!, normalized, kind: 'pubchem' }, sourceId: null });
      }
    }
    for (const entry of aliasEntries(named(w))) {
      idByAlias.set(entry.normalized, id);
      aliasRows.unshift({ productId: id, entry, sourceId: null });
    }
    byGrn.set(w.grn, id);
  }

  await saveAliases(supabase, userId, aliasRows);
  return byGrn;
}

/** "3 new: 1 from a company you track, 1 added (human milk oligosaccharides), 1 outside your product families". */
export function grasCheckMessage(o: Pick<GrasCheckOutcome, 'checked' | 'added' | 'updated' | 'linkedCompany' | 'addedFamily' | 'notTracked' | 'families' | 'errors'>): string {
  const parts: string[] = [];
  if (o.added === 0) parts.push(`No new notices (${o.checked} checked)`);
  else {
    const detail: string[] = [];
    if (o.linkedCompany) detail.push(`${o.linkedCompany} from ${o.linkedCompany === 1 ? 'a company' : 'companies'} you track`);
    if (o.addedFamily) detail.push(`${o.addedFamily} added${o.families.length ? ` (${o.families.join(', ')})` : ''}`);
    if (o.notTracked) detail.push(`${o.notTracked} outside your product families`);
    parts.push(`${o.added} new: ${detail.join(', ')}`);
  }
  if (o.updated) parts.push(`${o.updated} with a new FDA letter`);
  const message = parts.join('; ');
  return o.errors.length ? `${message}. Errors: ${o.errors.join('; ')}` : message;
}
