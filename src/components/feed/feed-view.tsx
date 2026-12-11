'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  FEED_ITEM_STATUSES,
  FEED_ITEM_STATUS_LABELS,
  FEED_SIGNALS,
  FEED_SIGNAL_DEFINITIONS,
  FEED_SIGNAL_LABELS,
  type FeedSignal,
  FEED_SOURCE_TYPES,
  FEED_SOURCE_TYPE_LABELS,
  SEARCH_FEED_SOURCE_TYPES,
  type FeedItemStatus,
  type FeedSourceType,
  type SearchFeedSourceType,
} from '@/lib/constants';
import type { FeedItem, FeedQuery } from '@/lib/types/database';
import { Spinner } from '@/components/ui/spinner';
import { formatLastRun } from '@/lib/feed/last-run';

/**
 * How to phrase a query for each search type. Each search works differently,
 * so the most effective structure differs: OpenAlex matches scholarly
 * titles/abstracts, open-web News ranks general pages, and Commercial
 * already restricts to wires/trade press and adds deal words.
 */
const QUERY_GUIDES: Record<SearchFeedSourceType, { structure: string; example: string; tip: string }> = {
  openalex: {
    structure: '[compound or product] + [production route or organism]',
    example: 'rebaudioside M fermentation Saccharomyces cerevisiae',
    tip: 'Matches titles and abstracts of scholarly papers. Use 3–5 specific technical terms; leave out business words like market, launch or price.',
  },
  web: {
    structure: '[subject] + [angle: cost, regulation, market, capacity] + [year]',
    example: 'precision fermentation whey protein cost parity 2026',
    tip: 'Open-web news and analysis. An angle and a year keep results specific and current. Wires and trade press are excluded here — use Commercial for those.',
  },
  commercial: {
    structure: '[compound, product category, or company] — nothing else',
    example: 'precision fermentation dairy protein',
    tip: 'Searches only press-release wires and trade press, and deal words (announces, partnership, funding, offtake…) are added for you, so keep the query to one subject. A company name also works well, e.g. Ginkgo Bioworks.',
  },
};

type RefreshResponse = {
  added?: number;
  queries?: number;
  emptyNewsrooms?: number;
  emptyNotes?: string[];
  notes?: string[];
  skipped?: { listing: number; undated: number };
  classified?: number;
  errors?: string[];
  error?: string;
  message?: string;
};

function summarizeRefresh(ok: boolean, body: RefreshResponse): string {
  if (!ok) return body.error ?? 'Refresh failed';
  if (body.message) return body.message;
  // A single newsroom whose page had no posts.
  if (body.queries === 1 && body.emptyNewsrooms && !body.errors?.length) {
    return body.emptyNotes?.length ? `No posts found. Why: ${body.emptyNotes.join('; ')}.` : 'No posts found';
  }
  if (body.queries === 1 && !body.added && body.notes?.length && !body.errors?.length) {
    return `No new posts. Note: ${body.notes.join('; ')}.`;
  }
  const parts = [`${body.added ?? 0} new`];
  const skipped = (body.skipped?.listing ?? 0) + (body.skipped?.undated ?? 0);
  if (skipped > 0) {
    parts.push(
      `skipped ${body.skipped!.listing} listing ${body.skipped!.listing === 1 ? 'page' : 'pages'} and ${body.skipped!.undated} undated`,
    );
  }
  if (body.classified) parts.push(`${body.classified} classified`);
  if (body.emptyNewsrooms) {
    parts.push(`no posts found on ${body.emptyNewsrooms} ${body.emptyNewsrooms === 1 ? 'newsroom' : 'newsrooms'}`);
  }
  const summary = parts.join(' · ');
  return body.errors?.length ? `${summary}. Errors: ${body.errors.join('; ')}` : summary;
}

/** A feed query with its company's name (newsroom queries only). */
export type FeedQueryWithCompany = FeedQuery & { companies: { name: string } | null };

/** "acme.com/news" for a newsroom URL. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

/** What a query is called in the list: its text, or the company for a newsroom. */
function queryLabel(q: FeedQueryWithCompany): string {
  return q.source_type === 'newsroom' ? `${q.companies?.name ?? 'Company'} newsroom` : q.query_text;
}

type Props = {
  queries: FeedQueryWithCompany[];
  items: FeedItem[];
  newCount: number;
};

export function FeedView({ queries, items, newCount }: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<string>('new');
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [addingQuery, setAddingQuery] = useState(false);
  const [savingQuery, setSavingQuery] = useState(false);
  const [newQueryText, setNewQueryText] = useState('');
  const [newQueryType, setNewQueryType] = useState<SearchFeedSourceType>('commercial');
  const [typeFilter, setTypeFilter] = useState<FeedSourceType | 'all'>('all');
  const [actionId, setActionId] = useState<string | null>(null);
  const [ingestingId, setIngestingId] = useState<string | null>(null);
  const [ingestErrors, setIngestErrors] = useState<Record<string, string>>({});
  const [showQueries, setShowQueries] = useState(false);
  const [signalFilter, setSignalFilter] = useState<FeedSignal | 'all'>('all');
  const [refreshSummary, setRefreshSummary] = useState<string | null>(null);
  const [runningQueryId, setRunningQueryId] = useState<string | null>(null);

  const queryById = new Map(queries.map((q) => [q.id, q]));
  const itemType = (item: FeedItem): FeedSourceType | null =>
    (item.feed_query_id ? queryById.get(item.feed_query_id)?.source_type : null) ?? null;
  const typesPresent = FEED_SOURCE_TYPES.filter((t) => items.some((i) => itemType(i) === t));

  const statusItems = (activeTab === 'all' ? items : items.filter((i) => i.status === activeTab)).filter(
    (i) => typeFilter === 'all' || itemType(i) === typeFilter,
  );
  const filteredItems =
    signalFilter === 'all' ? statusItems : statusItems.filter((i) => i.signal_type === signalFilter);
  const signalCounts = new Map<FeedSignal, number>();
  for (const item of statusItems) {
    if (item.signal_type) signalCounts.set(item.signal_type, (signalCounts.get(item.signal_type) ?? 0) + 1);
  }

  /**
   * Run every enabled query, or just one (`query`), then show what came
   * back and refresh the page.
   */
  async function runRefresh(query?: { id: string; text: string }) {
    setRefreshSummary(null);
    const label = query ? `"${query.text}"` : 'all queries';
    try {
      const res = await fetch('/api/feed/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(query ? { queryId: query.id } : {}),
      });
      const body = (await res.json().catch(() => ({}))) as RefreshResponse;
      setRefreshSummary(`Last refresh — ${label}: ${summarizeRefresh(res.ok, body)}`);
    } catch {
      setRefreshSummary(`Last refresh — ${label}: failed (network error)`);
    }
    router.refresh();
  }

  async function handleRefresh() {
    setRefreshing(true);
    await runRefresh();
    setRefreshing(false);
  }

  async function handleRunQuery(id: string, text: string) {
    setRunningQueryId(id);
    await runRefresh({ id, text });
    setRunningQueryId(null);
  }

  async function handleImportTopics() {
    setImporting(true);
    await fetch('/api/feed/queries/import-topics', { method: 'POST' });
    setImporting(false);
    router.refresh();
  }

  /** Save a new query, then run just that query so its results show right away. */
  async function handleCreateQuery(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingQuery(true);
    const data = new FormData(e.currentTarget);
    const queryText = String(data.get('queryText') ?? '');
    const res = await fetch('/api/feed/queries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queryText, sourceType: data.get('sourceType') }),
    });
    const created = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
    setSavingQuery(false);
    setNewQueryText('');
    setAddingQuery(false);
    if (res.ok && created?.id) {
      // Show the new row (with its Running… spinner) before the run finishes.
      router.refresh();
      await handleRunQuery(created.id, queryText);
    } else {
      setRefreshSummary(`Couldn't add the query: ${created?.error ?? `HTTP ${res.status}`}`);
      router.refresh();
    }
  }

  async function handleDeleteQuery(id: string) {
    await fetch(`/api/feed/queries/${id}`, { method: 'DELETE' });
    router.refresh();
  }

  async function handleToggleQuery(id: string, enabled: boolean) {
    await fetch(`/api/feed/queries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    router.refresh();
  }

  async function handleDismiss(id: string) {
    setActionId(id);
    await fetch(`/api/feed/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'dismissed' }),
    });
    setActionId(null);
    router.refresh();
  }

  async function handleReview(id: string) {
    setActionId(id);
    await fetch(`/api/feed/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'reviewed' }),
    });
    setActionId(null);
    router.refresh();
  }

  async function handleIngest(id: string) {
    setActionId(id);
    setIngestingId(id);
    setIngestErrors((prev) => ({ ...prev, [id]: '' }));
    try {
      const res = await fetch(`/api/feed/${id}/ingest`, { method: 'POST' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setIngestErrors((prev) => ({ ...prev, [id]: body.error ?? `Ingest failed (${res.status})` }));
      }
    } catch {
      setIngestErrors((prev) => ({ ...prev, [id]: 'Ingest failed: network error' }));
    }
    setIngestingId(null);
    setActionId(null);
    router.refresh();
  }

  return (
    <div>
      {/* Query management toggle */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleRefresh}
          disabled={refreshing || runningQueryId !== null}
          className="rounded bg-accent px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {refreshing ? 'Refreshing…' : '↻ Refresh all queries'}
        </button>
        <button
          onClick={() => setShowQueries(!showQueries)}
          className="rounded border border-border px-4 py-1.5 text-sm text-muted hover:text-foreground"
        >
          {showQueries ? 'Hide queries' : `Manage queries (${queries.length})`}
        </button>
        <span className="text-sm text-muted">
          {newCount} new {newCount === 1 ? 'item' : 'items'}
        </span>
      </div>
      {refreshSummary && <p className="mt-2 text-xs text-muted">{refreshSummary}</p>}

      {/* Queries section */}
      {showQueries && (
        <div className="mt-4 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Feed Queries</h2>
            <button
              onClick={handleImportTopics}
              disabled={importing}
              className="rounded px-3 py-1 text-xs text-accent hover:bg-accent/10 disabled:opacity-50"
            >
              {importing ? 'Importing…' : 'Import from topics'}
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {queries.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-3 rounded border border-border/50 px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleToggleQuery(q.id, !q.enabled)}
                    className={`h-4 w-4 rounded border ${
                      q.enabled
                        ? 'border-accent bg-accent'
                        : 'border-border bg-background'
                    }`}
                    title={q.enabled ? 'Disable' : 'Enable'}
                  >
                    {q.enabled && (
                      <span className="block text-center text-xs leading-4 text-white">✓</span>
                    )}
                  </button>
                  <span className={q.enabled ? '' : 'text-muted line-through'}>
                    {queryLabel(q)}
                  </span>
                  {q.source_type === 'newsroom' && (
                    <a
                      href={q.query_text}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-muted hover:text-accent hover:underline"
                    >
                      {shortUrl(q.query_text)} ↗
                    </a>
                  )}
                  <span className="rounded bg-surface-alt px-1.5 py-0.5 text-xs text-muted">
                    {FEED_SOURCE_TYPE_LABELS[q.source_type]}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span title={q.last_run_at ?? undefined}>
                    {q.last_run_at ? `Last run: ${formatLastRun(q.last_run_at)}` : formatLastRun(null)}
                  </span>
                  <button
                    onClick={() => handleRunQuery(q.id, queryLabel(q))}
                    disabled={runningQueryId !== null || refreshing}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-accent hover:bg-accent/10 disabled:opacity-50"
                    title="Run just this query"
                  >
                    {runningQueryId === q.id ? (
                      <>
                        <Spinner /> Running…
                      </>
                    ) : (
                      '▶ Run'
                    )}
                  </button>
                  <button
                    onClick={() => handleDeleteQuery(q.id)}
                    className="text-red-400 hover:text-red-300"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}

            {queries.length === 0 && (
              <p className="text-sm text-muted">
                No queries yet. Add a custom query or import from your topics.
              </p>
            )}
          </div>

          {addingQuery ? (
            <form onSubmit={handleCreateQuery} className="mt-3">
              <div className="flex gap-2">
                <input
                  name="queryText"
                  required
                  value={newQueryText}
                  onChange={(e) => setNewQueryText(e.target.value)}
                  placeholder={`e.g. ${QUERY_GUIDES[newQueryType].example}`}
                  className="flex-1 rounded border border-border bg-background px-3 py-1.5 text-sm"
                />
                <select
                  name="sourceType"
                  value={newQueryType}
                  onChange={(e) => setNewQueryType(e.target.value as SearchFeedSourceType)}
                  className="rounded border border-border bg-background px-2 py-1.5 text-sm"
                >
                  {SEARCH_FEED_SOURCE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {FEED_SOURCE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={savingQuery}
                  className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {savingQuery ? '…' : 'Add'}
                </button>
                <button
                  type="button"
                  onClick={() => setAddingQuery(false)}
                  className="rounded px-3 py-1.5 text-sm text-muted hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
              <div className="mt-2 rounded border border-border/50 bg-background/40 px-3 py-2 text-xs text-muted">
                <p>
                  <span className="font-medium text-foreground/80">Suggested structure: </span>
                  {QUERY_GUIDES[newQueryType].structure}
                </p>
                <p className="mt-1">
                  <span className="font-medium text-foreground/80">Example: </span>
                  <button
                    type="button"
                    onClick={() => setNewQueryText(QUERY_GUIDES[newQueryType].example)}
                    className="text-accent hover:underline"
                    title="Use this example"
                  >
                    {QUERY_GUIDES[newQueryType].example}
                  </button>
                </p>
                <p className="mt-1">{QUERY_GUIDES[newQueryType].tip}</p>
                <p className="mt-1">
                  To follow a company&apos;s newsroom, use Follow newsroom on its row in Competitive Intelligence.
                </p>
              </div>
            </form>
          ) : (
            <button
              onClick={() => setAddingQuery(true)}
              className="mt-3 w-full rounded border border-dashed border-border py-1.5 text-xs text-muted hover:border-accent hover:text-accent"
            >
              + Add query
            </button>
          )}
        </div>
      )}

      {/* Status tabs */}
      <div className="mt-6 flex gap-2 border-b border-border pb-2">
        {['all', ...FEED_ITEM_STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setActiveTab(s)}
            className={`rounded-md px-3 py-1 text-sm ${
              activeTab === s
                ? 'bg-accent/20 font-medium text-accent'
                : 'text-muted hover:text-foreground'
            }`}
          >
            {s === 'all' ? 'All' : FEED_ITEM_STATUS_LABELS[s as FeedItemStatus]}
            {s === 'new' && newCount > 0 && (
              <span className="ml-1 rounded-full bg-accent/20 px-1.5 text-xs">{newCount}</span>
            )}
          </button>
        ))}
      </div>

      {/* Source-type filter */}
      {typesPresent.length > 1 && (
        <div className="mt-3 flex items-center gap-2 text-xs text-muted">
          <span>From</span>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as FeedSourceType | 'all')}
            className="rounded border border-border bg-background px-2 py-1 text-xs"
          >
            <option value="all">All query types</option>
            {typesPresent.map((t) => (
              <option key={t} value={t}>
                {FEED_SOURCE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Signal filter */}
      {signalCounts.size > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(['all', ...FEED_SIGNALS] as const)
            .filter((s) => s === 'all' || signalCounts.has(s))
            .map((s) => (
              <button
                key={s}
                onClick={() => setSignalFilter(s)}
                title={s === 'all' ? undefined : FEED_SIGNAL_DEFINITIONS[s]}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  signalFilter === s
                    ? 'border-accent bg-accent/20 text-accent'
                    : 'border-border text-muted hover:text-foreground'
                }`}
              >
                {s === 'all' ? 'All signals' : `${FEED_SIGNAL_LABELS[s]} (${signalCounts.get(s)})`}
              </button>
            ))}
        </div>
      )}

      {/* Feed items */}
      <div className="mt-4 space-y-3">
        {filteredItems.length === 0 ? (
          <p className="py-12 text-center text-muted">
            No items{activeTab !== 'all' ? ` with status "${activeTab}"` : ''}. Try refreshing
            your queries.
          </p>
        ) : (
          filteredItems.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-border px-4 py-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-accent hover:underline"
                  >
                    {item.title}
                  </a>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    {item.authors && <span>{item.authors}</span>}
                    {item.published_date && (
                      <span>
                        {new Date(item.published_date + 'T00:00:00').toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                    <span className="rounded bg-surface-alt px-1.5 py-0.5">
                      {itemType(item) === 'newsroom'
                        ? `${queryById.get(item.feed_query_id!)?.companies?.name ?? 'Company'} newsroom`
                        : item.external_id?.startsWith('https://openalex.org')
                          ? 'Academic'
                          : 'Web'}
                    </span>
                    {item.signal_type && (
                      <span
                        title={FEED_SIGNAL_DEFINITIONS[item.signal_type]}
                        className="rounded bg-accent/15 px-1.5 py-0.5 font-medium text-accent"
                      >
                        {FEED_SIGNAL_LABELS[item.signal_type]}
                      </span>
                    )}
                  </div>
                  {item.signal_note && (
                    <p className="mt-1 text-sm text-foreground/90">{item.signal_note}</p>
                  )}
                  {item.abstract && (
                    <p className="mt-2 line-clamp-2 text-sm text-muted">{item.abstract}</p>
                  )}
                </div>
                <span className="shrink-0 rounded bg-surface-alt px-2 py-0.5 text-xs text-muted">
                  {FEED_ITEM_STATUS_LABELS[item.status as FeedItemStatus] ?? item.status}
                </span>
              </div>

              {item.status !== 'ingested' && (
                <div className="mt-2 flex gap-1">
                  {item.status === 'new' && (
                    <button
                      onClick={() => handleReview(item.id)}
                      disabled={actionId === item.id}
                      className="rounded px-2 py-0.5 text-xs text-muted hover:bg-surface-alt hover:text-foreground disabled:opacity-50"
                    >
                      Mark reviewed
                    </button>
                  )}
                  <button
                    onClick={() => handleDismiss(item.id)}
                    disabled={actionId === item.id}
                    className="rounded px-2 py-0.5 text-xs text-muted hover:bg-surface-alt hover:text-foreground disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                  <button
                    onClick={() => handleIngest(item.id)}
                    disabled={actionId === item.id}
                    className="inline-flex items-center gap-1.5 rounded bg-accent/10 px-2 py-0.5 text-xs text-accent hover:bg-accent/20 disabled:opacity-50"
                  >
                    {ingestingId === item.id ? (
                      <>
                        <Spinner /> Ingesting…
                      </>
                    ) : (
                      'Ingest →'
                    )}
                  </button>
                </div>
              )}
              {ingestErrors[item.id] && (
                <p className="mt-1 text-xs text-red-400">{ingestErrors[item.id]}</p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
