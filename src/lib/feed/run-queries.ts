import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database, FeedQuery } from '@/lib/types/database';

import { searchCommercial, searchNews, type JinaSearchOutcome } from './jina-search';
import { searchOpenAlex } from './openalex';
import { classifyPendingFeedItems } from './signal';

/**
 * Run feed queries: search each, dedup-insert results into feed_items
 * (web searches keep only dated, individual articles), stamp
 * last_run_at, then classify unclassified items by commercial signal.
 * Used for "Refresh all" and for running a single query.
 */

export type RunOutcome = {
  added: number;
  queries: number;
  skipped: { listing: number; undated: number };
  classified: number;
  errors: string[];
};

export type Searchers = {
  openalex: (query: string) => Promise<JinaSearchOutcome>;
  commercial: (query: string) => Promise<JinaSearchOutcome>;
  web: (query: string) => Promise<JinaSearchOutcome>;
  classify: (supabase: SupabaseClient<Database>) => Promise<number>;
};

const defaultSearchers: Searchers = {
  openalex: async (query) => ({
    results: (await searchOpenAlex(query)).map((r) => ({ ...r, content: null })),
    skipped: { listing: 0, undated: 0 },
  }),
  commercial: searchCommercial,
  web: searchNews,
  classify: classifyPendingFeedItems,
};

export async function runFeedQueries(
  supabase: SupabaseClient<Database>,
  userId: string,
  queries: Pick<FeedQuery, 'id' | 'query_text' | 'source_type'>[],
  searchers: Searchers = defaultSearchers,
): Promise<RunOutcome> {
  const outcome: RunOutcome = {
    added: 0,
    queries: queries.length,
    skipped: { listing: 0, undated: 0 },
    classified: 0,
    errors: [],
  };

  for (const query of queries) {
    try {
      const search = searchers[query.source_type];
      const { results, skipped } = await search(query.query_text);
      outcome.skipped.listing += skipped.listing;
      outcome.skipped.undated += skipped.undated;

      // One at a time, so a duplicate (unique url / external_id) is skipped
      // without losing the rest.
      for (const item of results) {
        const { error } = await supabase.from('feed_items').insert({
          user_id: userId,
          feed_query_id: query.id,
          title: item.title,
          authors: item.authors,
          abstract: item.abstract,
          url: item.url,
          external_id: item.externalId,
          published_date: item.publishedDate,
        });
        if (!error) outcome.added++;
      }

      await supabase.from('feed_queries').update({ last_run_at: new Date().toISOString() }).eq('id', query.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      outcome.errors.push(`Query "${query.query_text}": ${msg}`);
    }
  }

  try {
    outcome.classified = await searchers.classify(supabase);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    outcome.errors.push(`Signal classification: ${msg}`);
  }

  return outcome;
}
