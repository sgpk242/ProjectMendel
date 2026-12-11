import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/**
 * PATCH /api/companies/[id] — follow or unfollow a company.
 *
 * Body: `{ followed: boolean }`. Following sets `followed_at` to now;
 * unfollowing clears it. Separate from following the company's newsroom.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const followed = (body as Record<string, unknown> | null)?.followed;
  if (typeof followed !== 'boolean') {
    return NextResponse.json({ error: 'followed must be a boolean' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('companies')
    .update({ followed_at: followed ? new Date().toISOString() : null })
    .eq('id', id)
    .select('id, followed_at')
    .maybeSingle();
  if (error) return NextResponse.json({ error: `Failed to update company: ${error.message}` }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  return NextResponse.json(data, { status: 200 });
}
