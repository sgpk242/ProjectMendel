import { NextResponse } from 'next/server';

import { resolveNoticeReview, ReviewError, type ReviewAction } from '@/lib/gras/review';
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

  let action: ReviewAction;
  if (body.action === 'dismiss') action = { action: 'dismiss' };
  else if (body.action === 'use' && typeof body.classId === 'string' && body.classId) {
    action = { action: 'use', classId: body.classId };
  } else if (body.action === 'add' && body.newClass && typeof body.newClass === 'object') {
    const { name, parentId } = body.newClass as Record<string, unknown>;
    if (typeof name !== 'string' || typeof parentId !== 'string') {
      return NextResponse.json({ error: 'newClass needs a name and a parentId' }, { status: 400 });
    }
    action = { action: 'add', newClass: { name, parentId } };
  } else {
    return NextResponse.json({ error: "action must be 'use' (with classId), 'add' (with newClass) or 'dismiss'" }, { status: 400 });
  }

  try {
    return NextResponse.json(await resolveNoticeReview(supabase, user.id, grn, action));
  } catch (err) {
    if (err instanceof ReviewError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Review failed' }, { status: 500 });
  }
}
