import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: class {} }));

import { runFeedQueries, type Searchers } from './run-queries';

/** Fake Supabase: feed_items with a unique url; records last_run_at updates. */
function fakeSupabase(existingUrls: string[] = []) {
  const urls = new Set(existingUrls);
  const stamped: string[] = [];
  const client = {
    from(table: string) {
      if (table === 'feed_items') {
        return {
          insert: async (row: { url: string }) => {
            if (urls.has(row.url)) return { error: { code: '23505', message: 'duplicate' } };
            urls.add(row.url);
            return { error: null };
          },
        };
      }
      return {
        update: () => ({
          eq: async (_col: string, id: string) => {
            stamped.push(id);
            return { error: null };
          },
        }),
      };
    },
  };
  return { client: client as never, stamped };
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
  return { openalex: empty, commercial: empty, web: empty, classify: async () => 0, ...over };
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
});
