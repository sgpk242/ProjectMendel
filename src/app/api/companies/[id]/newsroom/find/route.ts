import { NextResponse } from 'next/server';

import { findNewsroom } from '@/lib/feed/newsroom';
import { createClient } from '@/lib/supabase/server';

export const maxDuration = 60;

/**
 * POST /api/companies/[id]/newsroom/find — likely newsroom pages for the
 * company (usual paths on its website, then one web search), for the user
 * to confirm. Nothing is followed here.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: company, error } = await supabase.from('companies').select('name, website').eq('id', id).maybeSingle();
  if (error) return NextResponse.json({ error: `Failed to load company: ${error.message}` }, { status: 500 });
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });

  try {
    const candidates = await findNewsroom(company);
    return NextResponse.json({ candidates }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Couldn’t search for a newsroom: ${msg}` }, { status: 502 });
  }
}
