import type { SupabaseClient } from '@supabase/supabase-js';

import type { GrasMatch } from '@/lib/constants';
import { classifyIntoClasses, type ClassifyItem, type ClassResult } from '@/lib/product-classes/classify';
import { loadClassMap, saveModelClasses } from '@/lib/product-classes/store';
import { watchedBy, type ClassMap } from '@/lib/product-classes/tree';
import { resolveCompounds } from '@/lib/pubchem';
import type { Database, Json } from '@/lib/types/database';

import { applyNoticeMatches, knownCompanyFinder, type NoticeToApply, type Resolve } from './apply';
import { fetchNoticeDetail, fetchNoticeList, type GrasDetail, type GrasListRow } from './fda';
import { decideNotice } from './match';
import { notifierCompanyName } from './notifier';

type Supabase = SupabaseClient<Database>;

/**
 * "Check GRAS notices": read page 1 of FDA's inventory, update the letter
 * of notices seen before, place each new notice (and any earlier notice
 * not yet classified) in the product class map, and decide
 * (`decideNotice`) whether to record it on a known company, add its company
 * and product (a watched class), send it to review, or only list it.
 */

export type GrasCheckOutcome = {
  /** Notices on the page. */
  checked: number;
  /** Notices seen for the first time. */
  added: number;
  /** Notices seen before whose FDA letter changed. */
  updated: number;
  /** Notices seen before that were classified on this check. */
  reclassified: number;
  linkedCompany: number;
  addedFamily: number;
  needReview: number;
  notTracked: number;
  /** Class names of 'family' matches, for the result line. */
  families: string[];
  errors: string[];
};

export type GrasDeps = {
  fetchList: () => Promise<GrasListRow[]>;
  fetchDetail: (grn: number) => Promise<GrasDetail>;
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap; watched: Set<string> }>;
  classify: (items: ClassifyItem[], map: ClassMap) => Promise<Map<string, ClassResult>>;
  resolve: Resolve;
  now: () => Date;
};

const defaultDeps: GrasDeps = {
  fetchList: fetchNoticeList,
  fetchDetail: fetchNoticeDetail,
  loadClasses: loadClassMap,
  classify: (items, map) => classifyIntoClasses(items, map, 'notice'),
  resolve: resolveCompounds,
  now: () => new Date(),
};

/** Detail pages fetched at once. */
const DETAIL_CONCURRENCY = 4;

type Candidate = {
  grn: number;
  substance: string;
  intendedUse: string | null;
  notifierName: string | null;
  fdaLetter: string | null;
  /** New: the FDA page read on this check. Absent for an earlier notice being classified. */
  fresh: { row: GrasListRow; detail: GrasDetail } | null;
  /** Earlier notice: its stored row. */
  stored: { id: string; match: GrasMatch; companyId: string | null; productId: string | null } | null;
};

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
    reclassified: 0,
    linkedCompany: 0,
    addedFamily: 0,
    needReview: 0,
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

  const candidates: Candidate[] = fresh
    .filter((r) => details.has(r.grn))
    .map((r) => {
      const d = details.get(r.grn)!;
      return {
        grn: r.grn,
        substance: d.substance || r.substance,
        intendedUse: d.intendedUse,
        notifierName: notifierCompanyName(d.notifier),
        fdaLetter: d.fdaLetter ?? r.fdaLetter,
        fresh: { row: r, detail: d },
        stored: null,
      };
    });

  // ---- earlier notices never classified (checked before the class map, or the model failed) ----
  const { data: unclassified, error: unclassifiedError } = await supabase
    .from('gras_notices')
    .select('id, grn, substance, intended_use, notifier, fda_letter, match, company_id, product_idea_id')
    .eq('user_id', userId)
    .is('class_id', null)
    .eq('review_status', 'none');
  if (unclassifiedError) throw new Error(`Failed to load GRAS notices: ${unclassifiedError.message}`);
  for (const r of unclassified ?? []) {
    candidates.push({
      grn: r.grn,
      substance: r.substance,
      intendedUse: r.intended_use,
      notifierName: notifierCompanyName(r.notifier),
      fdaLetter: r.fda_letter,
      fresh: null,
      stored: { id: r.id, match: r.match, companyId: r.company_id, productId: r.product_idea_id },
    });
  }
  if (candidates.length === 0) return outcome;

  // ---- class map placement (Groq) ----
  const { map, watched } = await deps.loadClasses(supabase);
  let classes = new Map<string, ClassResult>();
  try {
    classes = await deps.classify(
      candidates.map((c) => ({ key: String(c.grn), name: c.substance, context: c.intendedUse })),
      map,
    );
  } catch (err) {
    // Without classes, known companies still get their notices; the rest are classified next check.
    outcome.errors.push(`Product classes: ${err instanceof Error ? err.message : String(err)}`);
  }

  const knownCompany = await knownCompanyFinder(supabase, userId);

  const decided = candidates.map((c) => {
    const cls = classes.get(String(c.grn)) ?? null;
    const watchedClassId = watchedBy(map, cls?.classIds[0] ?? null, watched);
    // An earlier notice already linked keeps its match; it only gains a class.
    const keep = c.stored && c.stored.match !== 'none';
    const companyId = keep ? c.stored!.companyId : knownCompany(c.notifierName);
    const decision = keep
      ? { match: c.stored!.match, productName: null, createCompany: false, review: 'none' as const }
      : decideNotice(c, companyId, cls, watchedClassId);
    return { ...c, cls, companyId, decision };
  });

  // ---- products, companies and developer links for matched notices ----
  const toApply: NoticeToApply[] = decided
    .filter((d) => d.decision.match !== 'none' && d.decision.productName)
    .map((d) => ({
      grn: d.grn,
      substance: d.substance,
      productName: d.decision.productName!,
      moleculeClass: d.cls?.moleculeClass ?? null,
      notifierName: d.notifierName,
      companyId: d.companyId,
      createCompany: d.decision.createCompany,
      fdaLetter: d.fdaLetter,
      intendedUse: d.intendedUse,
      classIds: d.cls?.classIds ?? [],
      confidence: d.cls?.confidence ?? 0,
    }));
  const applied = await applyNoticeMatches(supabase, userId, toApply, deps.resolve, nowIso, outcome.errors);

  // An earlier linked notice's product gets the notice's classes too.
  for (const d of decided) {
    if (!d.stored || d.stored.match === 'none' || !d.stored.productId || !d.cls?.classIds.length) continue;
    try {
      await saveModelClasses(supabase, d.stored.productId, d.cls, nowIso);
    } catch (err) {
      outcome.errors.push(`GRN ${d.grn}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- record ----
  const classFields = (d: (typeof decided)[number]) => ({
    class_id: d.cls?.classIds[0] ?? null,
    class_confidence: d.cls ? d.cls.confidence : null,
    proposed_class: (d.cls?.proposedClass ?? null) as Json,
    short_name: d.cls?.shortName ?? null,
    review_status: d.decision.review,
  });

  const newRows: Database['public']['Tables']['gras_notices']['Insert'][] = [];
  for (const d of decided) {
    const linked = applied.get(d.grn);
    let match: GrasMatch = d.decision.match;
    let companyId = d.companyId;
    let productId: string | null = null;
    if (!d.stored || d.stored.match === 'none') {
      if (match !== 'none') {
        productId = linked?.productId ?? null;
        companyId = linked?.companyId ?? companyId;
        if (!productId || !companyId) match = 'none';
      }
    }
    const className = d.cls?.classIds[0] ? (map.byId.get(d.cls.classIds[0])?.name ?? null) : null;

    if (d.decision.review === 'pending') outcome.needReview++;
    if (!d.stored || d.stored.match === 'none') {
      if (match === 'family') {
        outcome.addedFamily++;
        if (className && !outcome.families.includes(className)) outcome.families.push(className);
      } else if (match === 'company' && !d.stored) outcome.linkedCompany++;
      else if (!d.stored && d.decision.review !== 'pending') outcome.notTracked++;
    }

    if (d.stored) {
      if (!d.cls) continue; // still unclassified: try again next check
      outcome.reclassified++;
      const update: Database['public']['Tables']['gras_notices']['Update'] = { ...classFields(d), updated_at: nowIso };
      if (d.stored.match === 'none') {
        Object.assign(update, {
          match,
          family: match === 'family' ? className : null,
          company_id: companyId,
          product_idea_id: productId,
        });
      } else {
        update.family = className;
      }
      const { error } = await supabase.from('gras_notices').update(update).eq('id', d.stored.id);
      if (error) outcome.errors.push(`GRN ${d.grn}: ${error.message}`);
      continue;
    }

    const { row, detail } = d.fresh!;
    newRows.push({
      user_id: userId,
      grn: d.grn,
      substance: d.substance,
      intended_use: detail.intendedUse,
      basis: detail.basis,
      notifier: detail.notifier,
      notifier_address: detail.notifierAddress,
      fda_letter: d.fdaLetter,
      letter_url: detail.letterUrl ?? row.letterUrl,
      notice_pdf_url: detail.noticePdfUrl,
      closure_date: detail.closureDate ?? row.closureDate,
      match,
      family: className,
      // A known notifier is linked even when no product could be saved.
      company_id: companyId,
      product_idea_id: productId,
      ...classFields(d),
      first_seen_at: nowIso,
      updated_at: nowIso,
    });
  }

  if (newRows.length > 0) {
    const { error: insertError } = await supabase
      .from('gras_notices')
      .upsert(newRows, { onConflict: 'user_id,grn', ignoreDuplicates: true });
    if (insertError) throw new Error(`Failed to save GRAS notices: ${insertError.message}`);
  }
  outcome.added = newRows.length;
  return outcome;
}

/** "3 new: 1 from a company you track, 1 added (Human Milk Oligosaccharides), 1 needs review, 1 outside your watched classes". */
export function grasCheckMessage(
  o: Pick<
    GrasCheckOutcome,
    'checked' | 'added' | 'updated' | 'reclassified' | 'linkedCompany' | 'addedFamily' | 'needReview' | 'notTracked' | 'families' | 'errors'
  >,
): string {
  const parts: string[] = [];
  const detail: string[] = [];
  if (o.linkedCompany) detail.push(`${o.linkedCompany} from ${o.linkedCompany === 1 ? 'a company' : 'companies'} you track`);
  if (o.addedFamily) detail.push(`${o.addedFamily} added${o.families.length ? ` (${o.families.join(', ')})` : ''}`);
  if (o.needReview) detail.push(`${o.needReview} ${o.needReview === 1 ? 'needs' : 'need'} review on Maintenance`);
  if (o.notTracked) detail.push(`${o.notTracked} outside your watched classes`);

  const head = [
    o.added ? `${o.added} new` : `No new notices (${o.checked} checked)`,
    o.reclassified ? `${o.reclassified} earlier ${o.reclassified === 1 ? 'notice' : 'notices'} classified` : null,
  ]
    .filter(Boolean)
    .join(', ');
  parts.push(detail.length ? `${head}: ${detail.join(', ')}` : head);
  if (o.updated) parts.push(`${o.updated} with a new FDA letter`);
  const message = parts.join('; ');
  return o.errors.length ? `${message}. Errors: ${o.errors.join('; ')}` : message;
}
