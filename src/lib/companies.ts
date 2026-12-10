import type { SupabaseClient } from '@supabase/supabase-js';

import { normalizeName } from '@/lib/pubchem';
import type { Database } from '@/lib/types/database';

/**
 * Companies (suppliers, buyers, developers of products), one row per company
 * per user, matched on a normalized name so "Ginkgo Bioworks, Inc." and
 * "Ginkgo Bioworks" are the same company.
 */

const LEGAL_SUFFIX =
  /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc|gmbh|ag|sa|s\.a|nv|bv|b\.v|ab|as|oy|spa|s\.p\.a|kg|pte|pty|holdings?|group)\.?$/i;

/** Matching form of a company name: normalized, legal suffixes and punctuation dropped. */
export function normalizeCompanyName(name: string): string {
  let value = normalizeName(name).replace(/[.,]+$/, '');
  for (let i = 0; i < 3; i++) {
    const next = value.replace(LEGAL_SUFFIX, '').replace(/[.,\s]+$/, '');
    if (next === value || !next) break;
    value = next;
  }
  return value;
}

/** Display form: trimmed, legal suffix kept as written. */
function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

/**
 * Ids for each company name, creating companies that don't exist yet.
 * Returns a map keyed by `normalizeCompanyName(name)`.
 */
export async function findOrCreateCompanies(
  supabase: SupabaseClient<Database>,
  userId: string,
  names: string[],
): Promise<Map<string, string>> {
  const wanted = new Map<string, string>();
  for (const name of names) {
    const key = normalizeCompanyName(name);
    if (key.length >= 2 && !wanted.has(key)) wanted.set(key, cleanName(name));
  }
  if (wanted.size === 0) return new Map();

  const keys = [...wanted.keys()];
  const { error: insertError } = await supabase.from('companies').upsert(
    keys.map((key) => ({ user_id: userId, name: wanted.get(key)!, name_normalized: key })),
    { onConflict: 'user_id,name_normalized', ignoreDuplicates: true },
  );
  if (insertError) throw new Error(`Failed to save companies: ${insertError.message}`);

  const { data, error } = await supabase
    .from('companies')
    .select('id, name_normalized')
    .eq('user_id', userId)
    .in('name_normalized', keys);
  if (error) throw new Error(`Failed to load companies: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.name_normalized, row.id]));
}
