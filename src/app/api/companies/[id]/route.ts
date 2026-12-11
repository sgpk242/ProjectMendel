import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';
import type { Database, Json } from '@/lib/types/database';

const PROFILE_FIELDS = ['description', 'headquarters'] as const;
const MAX_LENGTH: Record<(typeof PROFILE_FIELDS)[number], number> = { description: 600, headquarters: 120 };

/**
 * PATCH /api/companies/[id] — follow or unfollow a company, or edit its
 * profile.
 *
 * Body (any of): `{ followed: boolean }` sets or clears `followed_at`
 * (separate from following the newsroom); `{ description, headquarters }`
 * (text, or empty / null to clear) sets the field and marks it as edited by
 * hand, so a profile refresh never replaces it.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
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

  const update: Database['public']['Tables']['companies']['Update'] = {};
  if ('followed' in body) {
    if (typeof body.followed !== 'boolean') return NextResponse.json({ error: 'followed must be a boolean' }, { status: 400 });
    update.followed_at = body.followed ? new Date().toISOString() : null;
  }

  const edited = PROFILE_FIELDS.filter((f) => f in body);
  for (const field of edited) {
    const value = body[field];
    if (value !== null && typeof value !== 'string') return NextResponse.json({ error: `${field} must be text` }, { status: 400 });
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    if (text.length > MAX_LENGTH[field]) {
      return NextResponse.json({ error: `${field} is limited to ${MAX_LENGTH[field]} characters` }, { status: 400 });
    }
    update[field] = text || null;
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Nothing to update: send followed, description or headquarters' }, { status: 400 });
  }

  if (edited.length > 0) {
    const { data: current, error: loadError } = await supabase
      .from('companies')
      .select('profile_evidence')
      .eq('id', id)
      .maybeSingle();
    if (loadError) return NextResponse.json({ error: `Failed to load company: ${loadError.message}` }, { status: 500 });
    if (!current) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    const evidence =
      current.profile_evidence && typeof current.profile_evidence === 'object' && !Array.isArray(current.profile_evidence)
        ? { ...(current.profile_evidence as Record<string, Json>) }
        : {};
    for (const field of edited) evidence[field] = { manual: true };
    update.profile_evidence = evidence;
  }

  const { data, error } = await supabase
    .from('companies')
    .update(update)
    .eq('id', id)
    .select('id, followed_at, description, headquarters')
    .maybeSingle();
  if (error) return NextResponse.json({ error: `Failed to update company: ${error.message}` }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
  return NextResponse.json(data, { status: 200 });
}
