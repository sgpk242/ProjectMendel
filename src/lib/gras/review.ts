import type { SupabaseClient } from '@supabase/supabase-js';

import type { GrasMatch } from '@/lib/constants';
import { loadClassMap } from '@/lib/product-classes/store';
import { slugifyClassId, type ClassMap } from '@/lib/product-classes/tree';
import { resolveCompounds } from '@/lib/pubchem';
import type { Database } from '@/lib/types/database';

import { applyNoticeMatches, knownCompanyFinder, type Resolve } from './apply';
import { notifierCompanyName } from './notifier';

type Supabase = SupabaseClient<Database>;

/**
 * Resolve a GRAS notice waiting for class review (/maintenance):
 * - 'use': approve it in an existing class;
 * - 'add': add a new class to the map (under an existing one), then approve it there;
 * - 'dismiss': delete it; it's no longer tracked, and a later check may
 *   pick it up again (and send it back to review).
 * An approved notice is entered: its product is created or matched, and
 * its notifier (an existing company, or a new one) linked as developer.
 */
export type ReviewAction =
  | { action: 'dismiss' }
  | { action: 'use'; classId: string }
  | { action: 'add'; newClass: { name: string; parentId: string } };

export type ReviewDeps = {
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap }>;
  resolve: Resolve;
  now: () => Date;
};

const defaultDeps: ReviewDeps = { loadClasses: loadClassMap, resolve: resolveCompounds, now: () => new Date() };

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function resolveNoticeReview(
  supabase: Supabase,
  userId: string,
  grn: number,
  action: ReviewAction,
  overrides: Partial<ReviewDeps> = {},
): Promise<{ match: GrasMatch; classId: string | null; className: string | null; errors: string[] }> {
  const deps = { ...defaultDeps, ...overrides };
  const nowIso = deps.now().toISOString();

  const { data: rows, error } = await supabase
    .from('gras_notices')
    .select('id, grn, substance, short_name, intended_use, notifier, fda_letter')
    .eq('user_id', userId)
    .eq('grn', grn);
  if (error) throw new Error(`Failed to load the notice: ${error.message}`);
  const notice = rows?.[0];
  if (!notice) throw new ReviewError('Notice not found', 404);

  if (action.action === 'dismiss') {
    const { error: deleteError } = await supabase.from('gras_notices').delete().eq('id', notice.id);
    if (deleteError) throw new Error(`Failed to delete: ${deleteError.message}`);
    return { match: 'none', classId: null, className: null, errors: [] };
  }

  let { map } = await deps.loadClasses(supabase);
  let classId: string;
  if (action.action === 'add') {
    const name = action.newClass.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80) throw new ReviewError('A class name (up to 80 characters) is required', 400);
    if (!map.byId.has(action.newClass.parentId)) throw new ReviewError('Unknown parent class', 400);
    const taken = [...map.byId.values()].find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (taken) throw new ReviewError(`"${taken.name}" is already in the map; use it instead`, 400);
    classId = slugifyClassId(name, new Set(map.byId.keys()));
    const { error: insertError } = await supabase.from('product_class_additions').insert({
      user_id: userId,
      class_id: classId,
      parent_id: action.newClass.parentId,
      name,
      examples: [notice.short_name || notice.substance].map((s) => s.slice(0, 120)),
    });
    if (insertError) throw new Error(`Failed to add the class: ${insertError.message}`);
    ({ map } = await deps.loadClasses(supabase));
  } else {
    classId = action.classId;
  }
  const cls = map.byId.get(classId);
  if (!cls || classId === map.rootId) throw new ReviewError('Unknown class', 400);

  const notifierName = notifierCompanyName(notice.notifier);
  const companyId = (await knownCompanyFinder(supabase, userId))(notifierName);
  const errors: string[] = [];
  const applied = await applyNoticeMatches(
    supabase,
    userId,
    [
      {
        grn: notice.grn,
        substance: notice.substance,
        productName: notice.short_name || notice.substance,
        moleculeClass: null,
        notifierName,
        companyId,
        createCompany: !companyId,
        fdaLetter: notice.fda_letter,
        intendedUse: notice.intended_use,
        classIds: [classId],
        confidence: 1,
      },
    ],
    deps.resolve,
    nowIso,
    errors,
  );
  const linked = applied.get(notice.grn);
  const productId = linked?.productId ?? null;
  const linkedCompany = linked?.companyId ?? companyId;
  if (!productId) throw new Error(`Couldn't save the product${errors.length ? `: ${errors.join('; ')}` : ''}`);
  const match: GrasMatch = companyId ? 'company' : linkedCompany ? 'family' : 'none';

  const { error: updateError } = await supabase
    .from('gras_notices')
    .update({
      class_id: classId,
      class_confidence: 1,
      review_status: 'resolved',
      match,
      family: cls.name,
      company_id: linkedCompany,
      product_idea_id: productId,
      updated_at: nowIso,
    })
    .eq('id', notice.id);
  if (updateError) throw new Error(`Failed to save the review: ${updateError.message}`);
  return { match, classId, className: cls.name, errors };
}
