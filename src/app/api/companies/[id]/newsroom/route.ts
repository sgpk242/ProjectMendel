import { NextResponse } from 'next/server';

import { discoverFeedUrl, redirectsToHomepage } from '@/lib/feed/newsroom';
import { runFeedQueries } from '@/lib/feed/run-queries';
import { createClient } from '@/lib/supabase/server';
import { isValidUrl } from '@/lib/url';

// Following reads the newsroom once (feed discovery, a page read, signal tagging).
export const maxDuration = 300;

/**
 * POST /api/companies/[id]/newsroom — follow a company's newsroom.
 *
 * Body: `{ url }`, the newsroom page (or its RSS / Atom feed). Looks for a
 * feed, creates the company's 'newsroom' feed query, fills in the company's
 * website if it had none, then runs it once so its recent posts (last 180
 * days) show up in the Sources Feed. 409 if the company already has one.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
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
  const raw = (body as Record<string, unknown> | null)?.url;
  if (typeof raw !== 'string' || !isValidUrl(raw.trim())) {
    return NextResponse.json({ error: 'url must be an http(s) URL' }, { status: 400 });
  }
  const url = raw.trim();

  const { data: company, error: companyError } = await supabase
    .from('companies')
    .select('id, website')
    .eq('id', id)
    .maybeSingle();
  if (companyError) {
    return NextResponse.json({ error: `Failed to load company: ${companyError.message}` }, { status: 500 });
  }
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });

  if (await redirectsToHomepage(url)) {
    return NextResponse.json(
      {
        error:
          'That address redirects to the company’s home page, so it isn’t its newsroom. Open the site’s News or Press releases page and paste that address.',
      },
      { status: 400 },
    );
  }

  const feedUrl = await discoverFeedUrl(url).catch(() => null);

  const { data: query, error } = await supabase
    .from('feed_queries')
    .insert({ user_id: user.id, query_text: url, source_type: 'newsroom', company_id: id, feed_url: feedUrl })
    .select('id, query_text, source_type, feed_url, seen_urls')
    .single();
  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'This company’s newsroom is already followed' }, { status: 409 });
    }
    return NextResponse.json({ error: `Failed to follow newsroom: ${error.message}` }, { status: 500 });
  }

  if (!company.website) {
    await supabase.from('companies').update({ website: new URL(url).origin }).eq('id', id);
  }

  const outcome = await runFeedQueries(supabase, user.id, [query]);
  return NextResponse.json(
    {
      queryId: query.id,
      feedUrl,
      added: outcome.added,
      emptyNewsrooms: outcome.emptyNewsrooms,
      emptyNotes: outcome.emptyNotes,
      notes: outcome.notes,
      classified: outcome.classified,
      errors: outcome.errors,
    },
    { status: 201 },
  );
}

/**
 * DELETE /api/companies/[id]/newsroom — stop following. Posts already in
 * the feed stay there.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabase
    .from('feed_queries')
    .delete()
    .eq('company_id', id)
    .eq('source_type', 'newsroom')
    .select('id');
  if (error) return NextResponse.json({ error: `Failed to unfollow: ${error.message}` }, { status: 500 });
  if (!data || data.length === 0) return NextResponse.json({ error: 'Not following this newsroom' }, { status: 404 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
