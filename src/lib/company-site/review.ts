import type { SupabaseClient } from '@supabase/supabase-js';

import { chooseReviewClass, ReviewError, type ReviewAction } from '@/lib/product-classes/review-class';
import { loadClassMap, saveModelClasses } from '@/lib/product-classes/store';
import type { ClassMap } from '@/lib/product-classes/tree';
import { findOrCreateProducts, type Resolve } from '@/lib/product-match';
import { resolveCompounds } from '@/lib/pubchem';
import type { Database } from '@/lib/types/database';

type Supabase = SupabaseClient<Database>;

export type CompanyReviewDeps = {
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap }>;
  resolve: Resolve;
  now: () => Date;
};

const defaultDeps: CompanyReviewDeps = {
  loadClasses: loadClassMap,
  resolve: resolveCompounds,
  now: () => new Date(),
};

/**
 * Resolve a product found on a company's website that is waiting for class
 * review (/maintenance). Approving it (in an existing class, or a class
 * added for it) creates or matches the product, links the company to it
 * with the page as evidence, and removes it from the queue. Deleting it
 * removes it from the queue; the next Refresh profile may find it again.
 */
export async function resolveCompanyProductReview(
  supabase: Supabase,
  userId: string,
  reviewId: string,
  action: ReviewAction,
  overrides: Partial<CompanyReviewDeps> = {},
): Promise<{ productId: string | null; className: string | null }> {
  const deps = { ...defaultDeps, ...overrides };
  const { data: review, error } = await supabase
    .from('company_product_reviews')
    .select('id, company_id, product_name, aliases, brands, role, evidence_url, quote')
    .eq('id', reviewId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`Failed to load the review: ${error.message}`);
  if (!review) throw new ReviewError('Review not found', 404);

  const remove = async () => {
    const { error: deleteError } = await supabase.from('company_product_reviews').delete().eq('id', review.id);
    if (deleteError) throw new Error(`Failed to remove the review: ${deleteError.message}`);
  };
  if (action.action === 'dismiss') {
    await remove();
    return { productId: null, className: null };
  }

  const { classId, className } = await chooseReviewClass(
    supabase,
    userId,
    action,
    deps.loadClasses,
    review.product_name,
  );
  const ids = await findOrCreateProducts(
    supabase,
    userId,
    [
      {
        key: 'p',
        name: review.product_name,
        aliases: review.aliases,
        brands: review.brands,
        moleculeClass: null,
        create: true,
      },
    ],
    deps.resolve,
  );
  const productId = ids.get('p');
  if (!productId) throw new Error("Couldn't save the product");

  const { error: linkError } = await supabase.from('product_companies').upsert(
    {
      product_idea_id: productId,
      company_id: review.company_id,
      role: review.role,
      detail: review.role === 'developer' ? 'In development, per the company website' : 'Listed on the company website',
      evidence_url: review.evidence_url,
      quote: review.quote,
      found_by: 'company_profile',
    },
    { onConflict: 'product_idea_id,company_id,role', ignoreDuplicates: true },
  );
  if (linkError) throw new Error(`Failed to link the company: ${linkError.message}`);
  await saveModelClasses(supabase, productId, { classIds: [classId], confidence: 1 }, deps.now().toISOString());
  await remove();
  return { productId, className };
}
