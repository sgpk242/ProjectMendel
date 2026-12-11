import type { SupabaseClient } from '@supabase/supabase-js';

import { findOrCreateCompanies, normalizeCompanyName } from '@/lib/companies';
import type { MoleculeClass } from '@/lib/constants';
import { saveModelClasses } from '@/lib/product-classes/store';
import { findOrCreateProducts, type Resolve } from '@/lib/product-match';
import { loadAll } from '@/lib/supabase/load-all';
import type { Database } from '@/lib/types/database';

import { grasNoticeUrl } from './fda';
import { developerDetail } from './match';
import { notifierCompanyKeys } from './notifier';

type Supabase = SupabaseClient<Database>;

export type { Resolve };

/** Finds the user's company for a notifier name (itself, or its parent for a regional subsidiary). */
export async function knownCompanyFinder(supabase: Supabase, userId: string): Promise<(name: string | null) => string | null> {
  const companies = await loadAll((from, to) =>
    supabase.from('companies').select('id, name_normalized').eq('user_id', userId).range(from, to),
  );
  const companyByKey = new Map(companies.map((c) => [c.name_normalized, c.id]));
  return (name) => {
    if (!name) return null;
    for (const key of notifierCompanyKeys(name)) {
      const id = companyByKey.get(key);
      if (id) return id;
    }
    return null;
  };
}

export type NoticeToApply = {
  grn: number;
  /** The full GRAS substance, kept as an alias. */
  substance: string;
  productName: string;
  moleculeClass: MoleculeClass | null;
  notifierName: string | null;
  /** A known company, or null to create the notifier (when `createCompany`). */
  companyId: string | null;
  createCompany: boolean;
  fdaLetter: string | null;
  intendedUse: string | null;
  /** The notice's classes, given to its product. */
  classIds: string[];
  confidence: number;
};

/**
 * Record matched notices: find or create each notice's product (by PubChem
 * CID or alias, else a new unrated product), create notifiers that aren't
 * companies yet, link the notifier to the product as a developer (evidence =
 * the FDA notice page), and give the product the notice's classes.
 * Returns GRN → the product and company it was linked to (either may be
 * missing when it couldn't be saved).
 */
export async function applyNoticeMatches(
  supabase: Supabase,
  userId: string,
  notices: NoticeToApply[],
  resolve: Resolve,
  nowIso: string,
  errors: string[],
): Promise<Map<number, { productId: string | null; companyId: string | null }>> {
  const out = new Map<number, { productId: string | null; companyId: string | null }>();
  if (notices.length === 0) return out;

  const productIdByKey = await findOrCreateProducts(
    supabase,
    userId,
    notices.map((n) => ({
      key: String(n.grn),
      name: n.productName,
      aliases: n.substance !== n.productName ? [n.substance] : [],
      brands: [],
      moleculeClass: n.moleculeClass,
      create: true,
    })),
    resolve,
  );

  const toCreate = notices.filter((n) => n.createCompany && !n.companyId && n.notifierName);
  const createdIds =
    toCreate.length > 0 ? await findOrCreateCompanies(supabase, userId, toCreate.map((n) => n.notifierName!)) : new Map<string, string>();

  const links = new Map<string, Database['public']['Tables']['product_companies']['Insert']>();
  for (const n of notices) {
    const productId = productIdByKey.get(String(n.grn)) ?? null;
    const companyId = n.companyId ?? (n.createCompany && n.notifierName ? (createdIds.get(normalizeCompanyName(n.notifierName)) ?? null) : null);
    out.set(n.grn, { productId, companyId });
    if (!productId || !companyId) continue;
    const key = `${productId}|${companyId}`;
    if (links.has(key)) continue;
    links.set(key, {
      product_idea_id: productId,
      company_id: companyId,
      role: 'developer',
      detail: developerDetail(n.grn, n.fdaLetter, n.intendedUse),
      evidence_url: grasNoticeUrl(n.grn),
      found_by: 'gras',
    });
  }
  if (links.size > 0) {
    const { error } = await supabase
      .from('product_companies')
      .upsert([...links.values()], { onConflict: 'product_idea_id,company_id,role', ignoreDuplicates: true });
    if (error) errors.push(`Saving developers: ${error.message}`);
  }

  for (const n of notices) {
    const productId = out.get(n.grn)?.productId;
    if (!productId || n.classIds.length === 0) continue;
    try {
      await saveModelClasses(supabase, productId, n, nowIso);
    } catch (err) {
      errors.push(`GRN ${n.grn}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return out;
}
