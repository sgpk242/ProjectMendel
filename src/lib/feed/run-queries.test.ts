import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: class {} }));

import { runFeedQueries, type Searchers } from './run-queries';

/** Fake Supabase: feed_items with a unique url; records last_run_at updates. */
function fakeSupabase(existingUrls: string[] = []) {
  const urls = new Set(existingUrls);
  const stamped: string[] = [];
  const updates: Record<string, Record<string, unknown>> = {};
  const inserted: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      if (table === 'feed_items') {
        return {
          insert: async (row: { url: string }) => {
            if (urls.has(row.url)) return { error: { code: '23505', message: 'duplicate' } };
            urls.add(row.url);
            inserted.push(row);
            return { error: null };
          },
        };
      }
      return {
        update: (values: Record<string, unknown>) => ({
          eq: async (_col: string, id: string) => {
            stamped.push(id);
            updates[id] = values;
            return { error: null };
          },
        }),
      };
    },
  };
  return { client: client as never, stamped, updates, inserted };
}

const result = (url: string) => ({
  externalId: url,
  title: url,
  authors: null,
  abstract: null,
  url,
  publishedDate: '2026-12-01',
  content: null,
});

function searchers(over: Partial<Searchers> = {}): Searchers {
  const empty = async () => ({ results: [], skipped: { listing: 0, undated: 0 } });
  return { openalex: empty, commercial: empty, web: empty, newsroom: async () => ({ posts: [], note: null }), classify: async () => 0, ...over };
}

describe('runFeedQueries', () => {
  it('runs only the queries given and stamps each one', async () => {
    const { client, stamped } = fakeSupabase();
    const commercial = vi.fn(async () => ({ results: [result('https://a.test/1')], skipped: { listing: 2, undated: 1 } }));
    const web = vi.fn();
    const outcome = await runFeedQueries(client, 'u1', [{ id: 'q1', query_text: 'sweet proteins', source_type: 'commercial' }], searchers({ commercial, web }));
    expect(commercial).toHaveBeenCalledWith('sweet proteins');
    expect(web).not.toHaveBeenCalled();
    expect(stamped).toEqual(['q1']);
    expect(outcome).toMatchObject({ added: 1, queries: 1, skipped: { listing: 2, undated: 1 }, errors: [] });
  });

  it('skips duplicates and sums skip counts across queries', async () => {
    const { client } = fakeSupabase(['https://a.test/old']);
    const outcome = await runFeedQueries(
      client,
      'u1',
      [
        { id: 'q1', query_text: 'a', source_type: 'commercial' },
        { id: 'q2', query_text: 'b', source_type: 'web' },
      ],
      searchers({
        commercial: async () => ({ results: [result('https://a.test/old'), result('https://a.test/new')], skipped: { listing: 1, undated: 0 } }),
        web: async () => ({ results: [result('https://a.test/new')], skipped: { listing: 0, undated: 3 } }),
      }),
    );
    expect(outcome.added).toBe(1);
    expect(outcome.skipped).toEqual({ listing: 1, undated: 3 });
  });

  it('reports a failing query and keeps going', async () => {
    const { client, stamped } = fakeSupabase();
    const outcome = await runFeedQueries(
      client,
      'u1',
      [
        { id: 'q1', query_text: 'broken', source_type: 'commercial' },
        { id: 'q2', query_text: 'fine', source_type: 'openalex' },
      ],
      searchers({
        commercial: async () => {
          throw new Error('Jina Search API error: 429');
        },
        openalex: async () => ({ results: [result('https://doi.test/1')], skipped: { listing: 0, undated: 0 } }),
        classify: async () => 4,
      }),
    );
    expect(outcome.errors).toEqual(['Query "broken": Jina Search API error: 429']);
    expect(outcome.added).toBe(1);
    expect(outcome.classified).toBe(4);
    expect(stamped).toEqual(['q2']);
  });

  describe('newsroom queries', () => {
    const today = new Date('2026-12-11T12:00:00Z');
    const post = (slug: string, publishedDate: string | null) => ({
      url: `https://acme.com/news/${slug}`,
      title: slug,
      publishedDate,
      summary: `about ${slug}`,
    });

    it('first read: adds posts from the last 180 days and remembers every post seen', async () => {
      const { client, updates, inserted } = fakeSupabase();
      const newsroom = vi.fn(async () => ({
        posts: [post('recent', '2026-12-01'), post('old', '2025-01-01'), post('undated', null)],
        note: null,
      }));
      const outcome = await runFeedQueries(
        client,
        'u1',
        [{ id: 'n1', query_text: 'https://acme.com/news', source_type: 'newsroom', feed_url: 'https://acme.com/news/rss', seen_urls: [] }],
        searchers({ newsroom }),
        today,
      );
      expect(newsroom).toHaveBeenCalledWith({ pageUrl: 'https://acme.com/news', feedUrl: 'https://acme.com/news/rss' });
      expect(outcome.added).toBe(1);
      expect(inserted).toMatchObject([
        { feed_query_id: 'n1', url: 'https://acme.com/news/recent', abstract: 'about recent', published_date: '2026-12-01' },
      ]);
      expect(updates.n1.seen_urls).toEqual([
        'https://acme.com/news/recent',
        'https://acme.com/news/old',
        'https://acme.com/news/undated',
      ]);
      expect(updates.n1.last_run_at).toEqual(expect.any(String));
    });

    it('later reads: adds only posts not seen before', async () => {
      const { client, inserted } = fakeSupabase();
      const outcome = await runFeedQueries(
        client,
        'u1',
        [{ id: 'n1', query_text: 'https://acme.com/news', source_type: 'newsroom', feed_url: null, seen_urls: ['https://acme.com/news/recent'] }],
        searchers({ newsroom: async () => ({ posts: [post('recent', '2026-12-01'), post('brand-new', null)], note: null }) }),
        today,
      );
      expect(outcome.added).toBe(1);
      expect(inserted).toMatchObject([{ url: 'https://acme.com/news/brand-new', published_date: null }]);
    });

    it('notes when a first read found posts but none it could date', async () => {
      const { client } = fakeSupabase();
      const outcome = await runFeedQueries(
        client,
        'u1',
        [{ id: 'n1', query_text: 'https://acme.com/news', source_type: 'newsroom', seen_urls: [] }],
        searchers({ newsroom: async () => ({ posts: [post('a', null), post('b', null), post('old', '2024-01-01')], note: null }) }),
        today,
      );
      expect(outcome.added).toBe(0);
      expect(outcome.emptyNewsrooms).toBe(0);
      expect(outcome.notes).toEqual([
        'found 3 posts, 2 without a readable date; the first read only adds posts dated in the last 180 days',
      ]);
    });

    it('counts a newsroom with no posts as empty, not as an error, and still stamps it', async () => {
      const { client, stamped } = fakeSupabase();
      const outcome = await runFeedQueries(
        client,
        'u1',
        [{ id: 'n1', query_text: 'https://acme.com/news', source_type: 'newsroom' }],
        searchers({ newsroom: async () => ({ posts: [], note: 'the page had 3 links: 3 to other sites, 0 navigation' }) }),
        today,
      );
      expect(outcome).toMatchObject({
        added: 0,
        emptyNewsrooms: 1,
        emptyNotes: ['the page had 3 links: 3 to other sites, 0 navigation'],
        errors: [],
      });
      expect(stamped).toEqual(['n1']);
    });
  });
});
