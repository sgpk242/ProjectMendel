import type { SupabaseClient } from '@supabase/supabase-js';

import { loadAll } from '@/lib/supabase/load-all';
import { QueryError } from '@/lib/supabase/schema-errors';
import type { Database } from '@/lib/types/database';

import { classifyIntoClasses, type ClassResult, type Complete } from './classify';
import { buildClassMap, type ClassMap } from './tree';

type Supabase = SupabaseClient<Database>;

/** The merged class map (tree.json + the user's additions) and the watched class ids. */
export async function loadClassMap(supabase: Supabase): Promise<{ map: ClassMap; watched: Set<string> }> {
  const [{ data: additions, error: addError }, { data: watched, error: watchError }] = await Promise.all([
    supabase.from('product_class_additions').select('class_id, parent_id, name, examples, note, created_at').order('created_at'),
    supabase.from('watched_product_classes').select('class_id'),
  ]);
  if (addError) throw new QueryError(addError);
  if (watchError) throw new QueryError(watchError);
  const map = buildClassMap(
    (additions ?? []).map((a) => ({
      classId: a.class_id,
      parentId: a.parent_id,
      name: a.name,
      examples: a.examples,
      note: a.note,
      createdAt: a.created_at,
    })),
  );
  return { map, watched: new Set((watched ?? []).map((w) => w.class_id).filter((id) => map.byId.has(id))) };
}

/**
 * Save the model's classes for a product (first class first). Existing rows
 * are kept, manual ones included; the product is marked as classified.
 */
export async function saveModelClasses(
  supabase: Supabase,
  productId: string,
  result: Pick<ClassResult, 'classIds' | 'confidence'>,
  nowIso: string,
): Promise<void> {
  if (result.classIds.length > 0) {
    const { error } = await supabase.from('product_idea_classes').upsert(
      result.classIds.map((classId) => ({
        product_idea_id: productId,
        class_id: classId,
        confidence: result.confidence,
        assigned_by: 'model',
      })),
      { onConflict: 'product_idea_id,class_id', ignoreDuplicates: true },
    );
    if (error) throw new Error(`Failed to save product classes: ${error.message}`);
  }
  const { error } = await supabase.from('product_ideas').update({ classified_at: nowIso }).eq('id', productId);
  if (error) throw new Error(`Failed to mark product classified: ${error.message}`);
}

/**
 * Classify the given products (one Groq pass) and save their classes.
 * Returns how many got at least one class.
 */
export async function classifyProducts(
  supabase: Supabase,
  products: { id: string; name: string; description: string | null }[],
  options: { map?: ClassMap; complete?: Complete; now?: () => Date } = {},
): Promise<number> {
  if (products.length === 0) return 0;
  const map = options.map ?? (await loadClassMap(supabase)).map;
  const { data: aliases } = await supabase
    .from('product_aliases')
    .select('product_idea_id, alias')
    .in(
      'product_idea_id',
      products.map((p) => p.id),
    )
    .neq('kind', 'pubchem');
  const results = await classifyIntoClasses(
    products.map((p) => ({
      key: p.id,
      name: p.name,
      otherNames: (aliases ?? [])
        .filter((a) => a.product_idea_id === p.id && a.alias !== p.name)
        .map((a) => a.alias),
      context: p.description,
    })),
    map,
    'product',
    options.complete,
  );
  const nowIso = (options.now ?? (() => new Date()))().toISOString();
  let classified = 0;
  for (const p of products) {
    const r = results.get(p.id);
    if (!r) continue; // batch reply unusable: left for the next run
    await saveModelClasses(supabase, p.id, r, nowIso);
    if (r.classIds.length > 0) classified++;
  }
  return classified;
}

/**
 * /maintenance backfill: classify the next `limit` products the model hasn't
 * looked at (de-listed ones skipped), rated ones first.
 */
export async function classifyNextProducts(
  supabase: Supabase,
  limit: number,
  options: { complete?: Complete; now?: () => Date } = {},
): Promise<{ classified: number; remaining: number }> {
  const pending = await loadAll((from, to) =>
    supabase
      .from('product_ideas')
      .select('id, name, description, interest_rating')
      .is('classified_at', null)
      .or('interest_rating.is.null,interest_rating.gte.1')
      .order('interest_rating', { ascending: false, nullsFirst: false })
      .order('created_at')
      .range(from, to),
  );
  const batch = pending.slice(0, limit);
  if (batch.length === 0) return { classified: 0, remaining: 0 };

  const before = pending.length;
  const classified = await classifyProducts(supabase, batch, options);

  const { count, error } = await supabase
    .from('product_ideas')
    .select('id', { count: 'exact', head: true })
    .is('classified_at', null)
    .or('interest_rating.is.null,interest_rating.gte.1');
  if (error) throw new Error(`Failed to count products: ${error.message}`);
  // If a whole batch came back unusable, stop rather than loop on the same rows.
  if ((count ?? 0) >= before) throw new Error('The model returned no usable classes for this batch');
  return { classified, remaining: count ?? 0 };
}

/** After ingest: classify the source's linked products that haven't been classified. Never throws. */
export async function classifySourceProducts(supabase: Supabase, sourceId: string): Promise<void> {
  try {
    const { data: links, error } = await supabase
      .from('source_product_ideas')
      .select('product_idea_id')
      .eq('source_id', sourceId);
    if (error) throw error;
    const ids = [...new Set((links ?? []).map((l) => l.product_idea_id))];
    if (ids.length === 0) return;
    const { data: rows, error: productError } = await supabase
      .from('product_ideas')
      .select('id, name, description, interest_rating')
      .in('id', ids)
      .is('classified_at', null);
    if (productError) throw productError;
    const products = (rows ?? []).filter((p) => p.interest_rating !== 0);
    await classifyProducts(supabase, products);
  } catch (err) {
    console.error(`Product classes for source ${sourceId}:`, err instanceof Error ? err.message : err);
  }
}
