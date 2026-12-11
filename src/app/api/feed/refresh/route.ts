import { NextResponse } from 'next/server';

import { runFeedQueries } from '@/lib/feed/run-queries';
import { createClient } from '@/lib/supabase/server';

// Signal classification makes a few Groq calls after the searches.
export const maxDuration = 300;

/**
 * POST /api/feed/refresh — run feed queries and fetch new items (see
 * `runFeedQueries()`).
 *
 * Body (optional): `{ queryId }` runs just that query, even if it's
 * disabled (a manual run). Without it, every enabled query runs.
 *
 * Returns how many items were added, skipped and classified.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let queryId: string | null = null;
  const text = await request.text();
  if (text.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const value = (body as Record<string, unknown> | null)?.queryId;
    if (value !== undefined) {
      if (typeof value !== 'string' || !value) {
        return NextResponse.json({ error: 'queryId must be a non-empty string' }, { status: 400 });
      }
      queryId = value;
    }
  }

  const base = supabase.from('feed_queries').select('id, query_text, source_type, feed_url, seen_urls');
  const { data: queries, error } = queryId ? await base.eq('id', queryId) : await base.eq('enabled', true);

  if (error) {
    return NextResponse.json({ error: `Failed to load feed queries: ${error.message}` }, { status: 500 });
  }
  if (queryId && (!queries || queries.length === 0)) {
    return NextResponse.json({ error: 'Feed query not found' }, { status: 404 });
  }
  if (!queries || queries.length === 0) {
    return NextResponse.json({ added: 0, queries: 0, message: 'No enabled feed queries' }, { status: 200 });
  }

  const outcome = await runFeedQueries(supabase, user.id, queries);
  const { errors, ...rest } = outcome;
  return NextResponse.json({ ...rest, ...(errors.length > 0 ? { errors } : {}) }, { status: 200 });
}
