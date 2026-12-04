import { NextResponse } from 'next/server';

import { runProductResearch } from '@/lib/research';
import { createClient } from '@/lib/supabase/server';

// Several searches and page reads under Groq's per-minute token limit.
// On Vercel, 300s needs a plan that allows it.
export const maxDuration = 300;

/**
 * POST /api/product-ideas/[id]/research — research the product's market
 * size, suppliers and buyers, and applications from the web (see
 * `runProductResearch()`). Runs to completion before responding.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const result = await runProductResearch(supabase, id);
  if (!result.ok) {
    const status = result.error === 'Product not found' ? 404 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  return NextResponse.json({ warning: result.error }, { status: 200 });
}
