import type { SupabaseClient } from '@supabase/supabase-js';

import type { GrasNoticeRow } from '@/components/competitive/gras-notices';
import { loadAll } from '@/lib/supabase/load-all';
import type { Database } from '@/lib/types/database';

/** GRAS notices seen so far, newest GRN first, with their company and product. */
export async function loadGrasNotices(supabase: SupabaseClient<Database>, companyId?: string): Promise<GrasNoticeRow[]> {
  const rows = await loadAll((from, to) => {
    let q = supabase
      .from('gras_notices')
      .select(
        'grn, substance, notifier, intended_use, fda_letter, letter_url, closure_date, match, family, class_id, review_status, company_id, product_idea_id, product_ideas(name)',
      )
      .order('grn', { ascending: false });
    if (companyId) q = q.eq('company_id', companyId);
    return q.range(from, to);
  });
  return rows.map((r) => ({
    grn: r.grn,
    substance: r.substance,
    notifier: r.notifier,
    intendedUse: r.intended_use,
    fdaLetter: r.fda_letter,
    letterUrl: r.letter_url,
    closureDate: r.closure_date,
    match: r.match,
    family: r.family,
    classId: r.class_id,
    needsReview: r.review_status === 'pending',
    companyId: r.company_id,
    productId: r.product_idea_id,
    productName: r.product_ideas?.name ?? null,
  }));
}
