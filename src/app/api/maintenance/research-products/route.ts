import { NextResponse } from 'next/server';

import { runProductResearch } from '@/lib/research';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 300;

/**
 * POST /api/maintenance/research-products — research the next rated
 * product (interest 1–5) that has never been researched. One product per
 * request; returns `{ remaining }` so /maintenance can call it until 0.
 * A failed product is marked researched (with its error) so the run moves
 * on instead of retrying it forever; "Research again" on its page retries.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const pending = () =>
    supabase
      .from('product_ideas')
      .select('id', { count: 'exact' })
      .gte('interest_rating', 1)
      .is('researched_at', null)
      .order('interest_rating', { ascending: false })
      .limit(1);

  const { data, error } = await pending();
  if (error) {
    return NextResponse.json({ error: `Failed to load products: ${error.message}` }, { status: 500 });
  }
  const next = data?.[0];
  if (!next) return NextResponse.json({ remaining: 0 });

  const result = await runProductResearch(supabase, next.id);
  if (!result.ok) {
    await supabase.from('product_ideas').update({ researched_at: new Date().toISOString() }).eq('id', next.id);
  }

  const { count, error: countError } = await pending();
  if (countError) {
    return NextResponse.json({ error: `Failed to count products: ${countError.message}` }, { status: 500 });
  }
  return NextResponse.json({ remaining: count ?? 0, lastError: result.error });
}
