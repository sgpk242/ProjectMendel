import { NextResponse } from 'next/server';

import { classifyNextProducts } from '@/lib/product-classes/store';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 120;

const BATCH_SIZE = 40;

/**
 * POST /api/maintenance/product-classes — place the next batch of products
 * the model hasn't looked at in the product class map. Returns
 * `{ classified, remaining }`; /maintenance calls this until `remaining` is 0.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    return NextResponse.json(await classifyNextProducts(supabase, BATCH_SIZE));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
