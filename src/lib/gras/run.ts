import type { SupabaseClient } from '@supabase/supabase-js';

import type { GrasMatch } from '@/lib/constants';
import { classifyIntoClasses, type ClassifyItem, type ClassResult } from '@/lib/product-classes/classify';
import { loadClassMap, saveModelClasses } from '@/lib/product-classes/store';
import type { ClassMap } from '@/lib/product-classes/tree';
import { resolveCompounds } from '@/lib/pubchem';
import type { Database, Json } from '@/lib/types/database';

import { applyNoticeMatches, knownCompanyFinder, type NoticeToApply, type Resolve } from './apply';
import { fetchNoticeDetail, fetchNoticeList, type GrasDetail, type GrasListRow } from './fda';
import { decideNotice, type GrasAction } from './match';
import { notifierCompanyName } from './notifier';

type Supabase = SupabaseClient<Database>;

/**
 * "Check GRAS notices": read page 1 of FDA's inventory, update the letter
 * of stored notices, and for each notice not stored yet decide
 * (`decideNotice`): record it on a known company, add its company and
 * product (fits the class map, ≥ 70%), store it for review (40–70%), or
 * ignore it (not stored, so the next check analyzes it again).
 *
 * Only tracked notices (on a company / added) and those waiting for review
 * are stored. Deleting a product deletes its notices, and deleting a notice
 * from review removes it, so either can be picked up again.
 */

export type GrasCheckOutcome = {
  /** Notices on the page. */
  checked: number;
  /** Notices newly stored (tracked or waiting for review). */
  added: number;
  /** Stored notices whose FDA letter changed. */
  updated: number;
  /** Stored notices without a class that were classified on this check. */
  reclassified: number;
  linkedCompany: number;
  /** New companies and products added from the class map. */
  addedFromMap: number;
  needReview: number;
  /** Not on the class map (< 40%); not stored. */
  ignored: number;
  /** The model gave no answer, or a product couldn't be saved; not stored, tried again next check. */
  retry: number;
  /** Class names of added notices, for the result line. */
  classes: string[];
  errors: string[];
};

export type GrasDeps = {
  fetchList: () => Promise<GrasListRow[]>;
  fetchDetail: (grn: number) => Promise<GrasDetail>;
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap }>;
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
  /** Not stored yet: the FDA page read on this check. */
  fresh: { row: GrasListRow; detail: GrasDetail } | null;
  /** A stored, tracked notice that has no class yet (checked before the class map). */
  stored: { id: string; productId: string | null } | null;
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
    addedFromMap: 0,
    needReview: 0,
    ignored: 0,
    retry: 0,
    classes: [],
    errors: [],
  };
  const nowIso = deps.now().toISOString();

  const list = await deps.fetchList();
  outcome.checked = list.length;

  // ---- stored notices: update FDA's letter from the list ----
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

  // ---- notices not stored: their detail pages ----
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

  // ---- tracked notices stored before the class map: give them a class ----
  const { data: unclassified, error: unclassifiedError } = await supabase
    .from('gras_notices')
    .select('id, grn, substance, intended_use, notifier, fda_letter, product_idea_id')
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
      stored: { id: r.id, productId: r.product_idea_id },
    });
  }
  if (candidates.length === 0) return outcome;

  // ---- class map placement (Groq). Known notifiers are included only for
  // their short product name and classes; nothing gates them. ----
  const { map } = await deps.loadClasses(supabase);
  let classes = new Map<string, ClassResult>();
  try {
    classes = await deps.classify(
      candidates.map((c) => ({ key: String(c.grn), name: c.substance, context: c.intendedUse })),
      map,
    );
  } catch (err) {
    // Known companies still get their notices; the rest are tried again next check.
    outcome.errors.push(`Product classes: ${err instanceof Error ? err.message : String(err)}`);
  }

  const knownCompany = await knownCompanyFinder(supabase, userId);
  const className = (cls: ClassResult | null) => (cls?.classIds[0] ? (map.byId.get(cls.classIds[0])?.name ?? null) : null);
  const classFields = (cls: ClassResult | null) => ({
    class_id: cls?.classIds[0] ?? null,
    class_confidence: cls ? cls.confidence : null,
    proposed_class: (cls?.proposedClass ?? null) as Json,
    short_name: cls?.shortName ?? null,
  });

  // ---- stored notices: only their class is new ----
  for (const c of candidates.filter((c) => c.stored)) {
    const cls = classes.get(String(c.grn)) ?? null;
    if (!cls) continue; // tried again next check
    outcome.reclassified++;
    if (c.stored!.productId && cls.classIds.length > 0) {
      try {
        await saveModelClasses(supabase, c.stored!.productId, cls, nowIso);
      } catch (err) {
        outcome.errors.push(`GRN ${c.grn}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const { error } = await supabase
      .from('gras_notices')
      .update({ ...classFields(cls), family: className(cls), updated_at: nowIso })
      .eq('id', c.stored!.id);
    if (error) outcome.errors.push(`GRN ${c.grn}: ${error.message}`);
  }

  // ---- new notices ----
  const decided = candidates
    .filter((c) => c.fresh)
    .map((c) => {
      const cls = classes.get(String(c.grn)) ?? null;
      const companyId = knownCompany(c.notifierName);
      return { ...c, cls, companyId, decision: decideNotice(c, companyId, cls) };
    });

  const toApply: NoticeToApply[] = decided
    .filter((d) => d.decision.action === 'company' || d.decision.action === 'add')
    .map((d) => ({
      grn: d.grn,
      substance: d.substance,
      productName: d.decision.productName!,
      moleculeClass: d.cls?.moleculeClass ?? null,
      notifierName: d.notifierName,
      companyId: d.companyId,
      createCompany: d.decision.action === 'add',
      fdaLetter: d.fdaLetter,
      intendedUse: d.intendedUse,
      classIds: d.cls?.classIds ?? [],
      confidence: d.cls?.confidence ?? 0,
    }));
  const applied = await applyNoticeMatches(supabase, userId, toApply, deps.resolve, nowIso, outcome.errors);

  const rows: Database['public']['Tables']['gras_notices']['Insert'][] = [];
  for (const d of decided) {
    let action: GrasAction = d.decision.action;
    let match: GrasMatch = 'none';
    let companyId: string | null = null;
    let productId: string | null = null;
    if (action === 'company' || action === 'add') {
      const linked = applied.get(d.grn);
      productId = linked?.productId ?? null;
      companyId = linked?.companyId ?? d.companyId;
      // Couldn't save the product or company: not stored, tried again next check.
      if (!productId || !companyId) action = 'retry';
      else match = action === 'company' ? 'company' : 'family';
    }

    if (action === 'ignore') outcome.ignored++;
    if (action === 'retry') outcome.retry++;
    if (action === 'ignore' || action === 'retry') continue;
    if (action === 'company') outcome.linkedCompany++;
    if (action === 'review') outcome.needReview++;
    if (action === 'add') {
      outcome.addedFromMap++;
      const name = className(d.cls);
      if (name && !outcome.classes.includes(name)) outcome.classes.push(name);
    }

    const { row, detail } = d.fresh!;
    rows.push({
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
      family: className(d.cls),
      company_id: companyId,
      product_idea_id: productId,
      ...classFields(d.cls),
      review_status: action === 'review' ? 'pending' : 'none',
      first_seen_at: nowIso,
      updated_at: nowIso,
    });
  }

  if (rows.length > 0) {
    const { error: insertError } = await supabase
      .from('gras_notices')
      .upsert(rows, { onConflict: 'user_id,grn', ignoreDuplicates: true });
    if (insertError) throw new Error(`Failed to save GRAS notices: ${insertError.message}`);
  }
  outcome.added = rows.length;
  return outcome;
}

/**
 * "50 checked: 1 from a company you track, 1 added (Human Milk Oligosaccharides),
 * 1 needs review on Maintenance, 30 not on the tree (ignored)".
 */
export function grasCheckMessage(
  o: Pick<
    GrasCheckOutcome,
    | 'checked'
    | 'updated'
    | 'reclassified'
    | 'linkedCompany'
    | 'addedFromMap'
    | 'needReview'
    | 'ignored'
    | 'retry'
    | 'classes'
    | 'errors'
  >,
): string {
  const detail: string[] = [];
  if (o.linkedCompany) detail.push(`${o.linkedCompany} from ${o.linkedCompany === 1 ? 'a company' : 'companies'} you track`);
  if (o.addedFromMap) detail.push(`${o.addedFromMap} added${o.classes.length ? ` (${o.classes.join(', ')})` : ''}`);
  if (o.needReview) detail.push(`${o.needReview} ${o.needReview === 1 ? 'needs' : 'need'} review on Maintenance`);
  if (o.ignored) detail.push(`${o.ignored} not on the tree (ignored)`);
  if (o.retry) detail.push(`${o.retry} to retry next check`);

  const parts = [detail.length ? `${o.checked} checked: ${detail.join(', ')}` : `No new notices (${o.checked} checked)`];
  if (o.reclassified) parts.push(`${o.reclassified} earlier ${o.reclassified === 1 ? 'notice' : 'notices'} classified`);
  if (o.updated) parts.push(`${o.updated} with a new FDA letter`);
  const message = parts.join('; ');
  return o.errors.length ? `${message}. Errors: ${o.errors.join('; ')}` : message;
}
