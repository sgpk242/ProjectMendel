import { NextResponse } from 'next/server';

import { resolveNoticeReview } from '@/lib/gras/review';
import { parseReviewAction, ReviewError } from '@/lib/product-classes/review-class';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 60;

/**
 * POST /api/gras/[grn]/review — resolve a GRAS notice waiting for class
 * review. Body: `{ action: 'use', classId }`, `{ action: 'add', newClass:
 * { name, parentId } }` or `{ action: 'dismiss' }`. See `resolveNoticeReview()`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ grn: string }> }) {
  const { grn: grnParam } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const grn = Number(grnParam);
  if (!Number.isInteger(grn) || grn <= 0) return NextResponse.json({ error: 'Invalid GRN' }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const action = parseReviewAction(body);
  if (typeof action === 'string') return NextResponse.json({ error: action }, { status: 400 });

  try {
    return NextResponse.json(await resolveNoticeReview(supabase, user.id, grn, action));
  } catch (err) {
    if (err instanceof ReviewError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Review failed' }, { status: 500 });
  }
}
