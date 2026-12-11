import type { SupabaseClient } from '@supabase/supabase-js';

import { aliasEntries, matchProduct } from '@/lib/compound-names';
import type { MoleculeClass } from '@/lib/constants';
import { saveAliases } from '@/lib/product-aliases';
import { normalizeName, type CompoundLookup } from '@/lib/pubchem';
import { loadAll } from '@/lib/supabase/load-all';
import type { Database } from '@/lib/types/database';

type Supabase = SupabaseClient<Database>;

/** PubChem lookups for product names (`resolveCompounds`, or a stub in tests). */
export type Resolve = (
  supabase: Supabase,
  compounds: { name: string; aliases: string[] }[],
) => Promise<(CompoundLookup | null)[]>;

export type ProductToMatch = {
  /** Caller's key for the result map. */
  key: string;
  name: string;
  /** Other names (synonyms, abbreviations, the full GRAS substance). */
  aliases: string[];
  brands: string[];
  moleculeClass: MoleculeClass | null;
  /** Create an unrated product when nothing matches; else leave it unmatched. */
  create: boolean;
};

/**
 * The user's product for each item: an existing product with the same
 * PubChem CID or any alias, else (when `create`) a new unrated product.
 * Names of matched or created products are saved as aliases, so a later
 * mention under any of them lands on the same product. Returns key → product
 * id; items left unmatched are missing from the map.
 */
export async function findOrCreateProducts(
  supabase: Supabase,
  userId: string,
  items: ProductToMatch[],
  resolve: Resolve,
): Promise<Map<string, string>> {
  const byKey = new Map<string, string>();
  if (items.length === 0) return byKey;

  const [lookups, products, aliases] = await Promise.all([
    resolve(
      supabase,
      items.map((w) => ({ name: w.name, aliases: [] })),
    ),
    loadAll((from, to) =>
      supabase.from('product_ideas').select('id, name, pubchem_cid').eq('user_id', userId).range(from, to),
    ),
    loadAll((from, to) =>
      supabase
        .from('product_aliases')
        .select('product_idea_id, alias_normalized')
        .eq('user_id', userId)
        .range(from, to),
    ),
  ]);
  const idByCid = new Map<number, string>();
  const idByAlias = new Map<string, string>();
  for (const p of products) {
    if (p.pubchem_cid !== null) idByCid.set(p.pubchem_cid, p.id);
    idByAlias.set(normalizeName(p.name), p.id);
  }
  for (const a of aliases) idByAlias.set(a.alias_normalized, a.product_idea_id);

  const named = (w: ProductToMatch) => ({
    name: w.name,
    aliases: w.aliases.filter((a) => normalizeName(a) !== normalizeName(w.name)),
    brands: w.brands,
  });
  const aliasRows: Parameters<typeof saveAliases>[2] = [];

  for (const [i, w] of items.entries()) {
    const lookup = lookups[i];
    let id = matchProduct(named(w), lookup, idByCid, idByAlias);
    if (!id) {
      if (!w.create) continue;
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
        if (normalized)
          aliasRows.push({
            productId: id,
            entry: { alias: synonym!, normalized, kind: 'pubchem' },
            sourceId: null,
          });
      }
    }
    for (const entry of aliasEntries(named(w))) {
      idByAlias.set(entry.normalized, id);
      aliasRows.unshift({ productId: id, entry, sourceId: null });
    }
    byKey.set(w.key, id);
  }

  await saveAliases(supabase, userId, aliasRows);
  return byKey;
}
