import { after, NextResponse } from 'next/server';

import { prepareNewCompany } from '@/lib/company-site/create';
import { runCompanyProfile } from '@/lib/company-site/run';
import { loadAll } from '@/lib/supabase/load-all';
import { createClient } from '@/lib/supabase/server';
import type { Json } from '@/lib/types/database';

// Covers the profile run scheduled with `after()`: up to ~7 page reads and
// two or three Groq calls under the per-minute token limit.
export const maxDuration = 300;

/**
 * POST /api/companies — add a company from its homepage URL.
 *
 * Body: `{ url, name? }`. Checks the address loads and isn't a company
 * already in Mendel (409 with `existing`), creates the company (followed),
 * responds 201 with its id, then builds its profile in the background
 * (`profile_status` on the row tracks it). See `prepareNewCompany()` and
 * `runCompanyProfile()`.
 */
export async function POST(request: Request) {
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
  if (typeof body.url !== 'string') return NextResponse.json({ error: 'url is required' }, { status: 400 });
  if (body.name != null && (typeof body.name !== 'string' || body.name.length > 120)) {
    return NextResponse.json({ error: 'name must be text (up to 120 characters)' }, { status: 400 });
  }

  let existing;
  try {
    existing = await loadAll((from, to) =>
      supabase.from('companies').select('id, name, name_normalized, website').eq('user_id', user.id).range(from, to),
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to load companies',
      },
      { status: 500 },
    );
  }

  const prepared = await prepareNewCompany(
    { url: body.url, name: (body.name as string | undefined) ?? null },
    existing,
  );
  if ('error' in prepared) {
    return NextResponse.json(
      { error: prepared.error, existing: prepared.existing ?? null },
      { status: prepared.status },
    );
  }

  const nowIso = new Date().toISOString();
  const { data: company, error } = await supabase
    .from('companies')
    .insert({
      user_id: user.id,
      name: prepared.name,
      name_normalized: prepared.nameNormalized,
      website: prepared.website,
      followed_at: nowIso,
      profile_status: 'pending',
      profile_evidence: (prepared.nameGuessed ? { name: { guessed: true } } : {}) as Json,
    })
    .select('id, name')
    .single();
  if (error || !company) {
    if (error?.code === '23505')
      return NextResponse.json({ error: `${prepared.name} is already in your companies.` }, { status: 409 });
    return NextResponse.json(
      {
        error: `Failed to add the company: ${error?.message ?? 'unknown error'}`,
      },
      { status: 500 },
    );
  }

  after(() => runCompanyProfile(supabase, user.id, company.id));
  return NextResponse.json({ id: company.id, name: company.name }, { status: 201 });
}
