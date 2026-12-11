import { createHash } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database, FeedQuery } from '@/lib/types/database';

import { searchCommercial, searchNews, type JinaSearchOutcome } from './jina-search';
import { readNewsroom, selectNewPosts, type NewsroomRead } from './newsroom';
import { searchOpenAlex } from './openalex';
import { classifyPendingFeedItems } from './signal';

/**
 * Run feed queries: search each, dedup-insert results into feed_items
 * (web searches keep only dated, individual articles), stamp
 * last_run_at, then classify unclassified items by commercial signal.
 * Newsroom queries read the company's newsroom instead and add only posts
 * not seen before (`selectNewPosts`), remembering what they saw.
 * Used for "Refresh all" and for running a single query.
 */

export type RunOutcome = {
  added: number;
  queries: number;
  skipped: { listing: number; undated: number };
  classified: number;
  /** Newsroom queries whose page or feed had no posts at all. */
  emptyNewsrooms: number;
  /** Why each empty newsroom had none, when known. */
  emptyNotes: string[];
  /** Other notes on newsrooms that added nothing (e.g. posts found but undated on a first read). */
  notes: string[];
  errors: string[];
};

export type Searchers = {
  openalex: (query: string) => Promise<JinaSearchOutcome>;
  commercial: (query: string) => Promise<JinaSearchOutcome>;
  web: (query: string) => Promise<JinaSearchOutcome>;
  newsroom: (source: { pageUrl: string; feedUrl: string | null }) => Promise<NewsroomRead>;
  classify: (supabase: SupabaseClient<Database>) => Promise<number>;
};

const defaultSearchers: Searchers = {
  openalex: async (query) => ({
    results: (await searchOpenAlex(query)).map((r) => ({ ...r, content: null })),
    skipped: { listing: 0, undated: 0 },
  }),
  commercial: searchCommercial,
  web: searchNews,
  newsroom: (source) => readNewsroom(source),
  classify: classifyPendingFeedItems,
};

export type RunnableQuery = Pick<FeedQuery, 'id' | 'query_text' | 'source_type'> &
  Partial<Pick<FeedQuery, 'feed_url' | 'seen_urls'>>;

type NewItem = {
  title: string;
  authors: string | null;
  abstract: string | null;
  url: string;
  externalId: string;
  publishedDate: string | null;
};

export async function runFeedQueries(
  supabase: SupabaseClient<Database>,
  userId: string,
  queries: RunnableQuery[],
  searchers: Searchers = defaultSearchers,
  today: Date = new Date(),
): Promise<RunOutcome> {
  const outcome: RunOutcome = {
    added: 0,
    queries: queries.length,
    skipped: { listing: 0, undated: 0 },
    classified: 0,
    emptyNewsrooms: 0,
    emptyNotes: [],
    notes: [],
    errors: [],
  };

  for (const query of queries) {
    try {
      let items: NewItem[];
      const stamp: { last_run_at: string; seen_urls?: string[] } = { last_run_at: new Date().toISOString() };

      if (query.source_type === 'newsroom') {
        const { posts, note } = await searchers.newsroom({ pageUrl: query.query_text, feedUrl: query.feed_url ?? null });
        // Nothing recognisable as a post (a page built by JavaScript, or not
        // a newsroom) is reported as "No posts found", not "0 new".
        if (posts.length === 0) {
          outcome.emptyNewsrooms++;
          if (note) outcome.emptyNotes.push(note);
        }
        const firstRead = (query.seen_urls ?? []).length === 0;
        const selected = selectNewPosts(posts, query.seen_urls ?? [], today);
        const undated = posts.filter((p) => !p.publishedDate).length;
        if (firstRead && posts.length > 0 && selected.posts.length === 0 && undated > 0) {
          // Otherwise "No new posts" hides that the page's dates couldn't be read.
          outcome.notes.push(
            `found ${posts.length} ${posts.length === 1 ? 'post' : 'posts'}, ${undated} without a readable date; the first read only adds posts dated in the last 180 days`,
          );
        }
        stamp.seen_urls = selected.seenUrls;
        items = selected.posts.map((p) => ({
          title: p.title,
          authors: null,
          abstract: p.summary,
          url: p.url,
          externalId: createHash('sha256').update(p.url).digest('hex'),
          publishedDate: p.publishedDate,
        }));
      } else {
        const { results, skipped } = await searchers[query.source_type](query.query_text);
        outcome.skipped.listing += skipped.listing;
        outcome.skipped.undated += skipped.undated;
        items = results;
      }

      // One at a time, so a duplicate (unique url / external_id) is skipped
      // without losing the rest.
      for (const item of items) {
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

      await supabase.from('feed_queries').update(stamp).eq('id', query.id);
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
