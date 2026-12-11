import { NextResponse } from 'next/server';

import { resolveCompanyProductReview } from '@/lib/company-site/review';
import { parseReviewAction, ReviewError } from '@/lib/product-classes/review-class';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 60;

/**
 * POST /api/company-product-reviews/[id] — resolve a product found on a
 * company's website that is waiting for class review. Body: `{ action:
 * 'use', classId }`, `{ action: 'add', newClass: { name, parentId } }` or
 * `{ action: 'dismiss' }`. See `resolveCompanyProductReview()`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const action = parseReviewAction(body);
  if (typeof action === 'string') return NextResponse.json({ error: action }, { status: 400 });

  try {
    return NextResponse.json(await resolveCompanyProductReview(supabase, user.id, id, action));
  } catch (err) {
    if (err instanceof ReviewError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Review failed' }, { status: 500 });
  }
}
