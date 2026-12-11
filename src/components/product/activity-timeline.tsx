'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';

import {
  FEED_SIGNALS,
  FEED_SIGNAL_DEFINITIONS,
  FEED_SIGNAL_LABELS,
  PRODUCTION_METHOD_LABELS,
  type FeedSignal,
  type ProductionMethod,
} from '@/lib/constants';
import { activityDate, type AddedEvent } from '@/lib/product-activity';
import { grasNoticeUrl } from '@/lib/gras/fda';

export type ActivityItem = {
  id: string;
  title: string | null;
  url: string;
  published_date: string | null;
  captured_at: string;
  signal_type: FeedSignal | null;
  context: string | null;
  production_method: ProductionMethod | null;
  production_detail: string | null;
  production_evidence_url: string | null;
};

/** "from the article" when the route came from the source itself, else the page's host. */
function evidenceLabel(evidenceUrl: string, sourceUrl: string): string {
  if (evidenceUrl === sourceUrl) return 'from the article';
  try {
    return `from ${new URL(evidenceUrl).hostname.replace(/^www\./, '')}`;
  } catch {
    return 'evidence';
  }
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** The "Added to Mendel" entry: its date and what added the product. */
function AddedEntry({ added }: { added: AddedEvent }) {
  const { origin } = added;
  return (
    <li className="relative">
      <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent/60" />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>{formatDate(added.date)}</span>
        <span className="rounded border border-border px-1.5 py-0.5 font-medium">Added to Mendel</span>
      </div>
      <p className="mt-0.5 text-sm text-muted">
        {origin.kind === 'gras' ? (
          <>
            From FDA GRAS notice{' '}
            <a
              href={grasNoticeUrl(origin.grn)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              GRN {origin.grn}
            </a>
            {origin.notifier ? ` (${origin.notifier})` : null}
          </>
        ) : origin.kind === 'company' ? (
          <>
            From{' '}
            <Link
              href={`/competitive-intelligence/company/${origin.companyId}`}
              className="text-accent hover:underline"
            >
              {origin.companyName}
            </Link>
            &apos;s website
          </>
        ) : origin.kind === 'source' ? (
          <>
            From{' '}
            <Link href={`/source/${origin.sourceId}`} className="text-accent hover:underline">
              {origin.title || 'a source'}
            </Link>
          </>
        ) : (
          'Added by hand, or from a record since removed'
        )}
      </p>
    </li>
  );
}

/**
 * Every source that mentions the product, newest first (items arrive
 * sorted): date, commercial signal, what the source said about the product,
 * and how it says it's made. Filterable by signal. The day the product was
 * added to Mendel is an entry too, placed by date (hidden while filtering).
 */
export function ActivityTimeline({ items, added }: { items: ActivityItem[]; added?: AddedEvent | null }) {
  const [filter, setFilter] = useState<FeedSignal | 'all'>('all');
  const counts = new Map<FeedSignal, number>();
  for (const item of items) {
    if (item.signal_type) counts.set(item.signal_type, (counts.get(item.signal_type) ?? 0) + 1);
  }
  const shown = filter === 'all' ? items : items.filter((i) => i.signal_type === filter);

  if (items.length === 0 && !added) {
    return <p className="mt-2 text-sm text-muted">No sources reference this compound.</p>;
  }
  // The added entry goes after every source dated the same day or later.
  const addedAt = added && filter === 'all' ? shown.findIndex((s) => activityDate(s) < added.date) : -2;

  return (
    <div className="mt-2">
      {counts.size > 0 ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(['all', ...FEED_SIGNALS] as const)
            .filter((s) => s === 'all' || counts.has(s))
            .map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setFilter(s)}
                title={s === 'all' ? undefined : FEED_SIGNAL_DEFINITIONS[s]}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  filter === s
                    ? 'border-accent bg-accent/20 text-accent'
                    : 'border-border text-muted hover:text-foreground'
                }`}
              >
                {s === 'all' ? `All (${items.length})` : `${FEED_SIGNAL_LABELS[s]} (${counts.get(s)})`}
              </button>
            ))}
        </div>
      ) : null}

      {items.length === 0 ? <p className="mb-3 text-sm text-muted">No sources reference this compound.</p> : null}
      <ol className="space-y-3 border-l border-border pl-4">
        {shown.map((s, i) => (
          <Fragment key={s.id}>
            {i === addedAt && added ? <AddedEntry added={added} /> : null}
            <li className="relative">
              <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-border" />
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span>{formatDate(activityDate(s))}</span>
                {s.signal_type ? (
                  <span
                    title={FEED_SIGNAL_DEFINITIONS[s.signal_type]}
                    className="rounded bg-accent/15 px-1.5 py-0.5 font-medium text-accent"
                  >
                    {FEED_SIGNAL_LABELS[s.signal_type]}
                  </span>
                ) : null}
              </div>
              <Link href={`/source/${s.id}`} className="mt-0.5 block text-sm text-accent hover:underline">
                {s.title || 'Untitled'}
              </Link>
              {s.context ? <p className="mt-0.5 text-xs italic text-muted">&ldquo;{s.context}&rdquo;</p> : null}
              {s.production_method ? (
                <p className="mt-0.5 text-xs text-muted">
                  <span className="text-foreground/90">{PRODUCTION_METHOD_LABELS[s.production_method]}</span>
                  {s.production_detail ? ` — ${s.production_detail}` : null}
                  {s.production_evidence_url ? (
                    <>
                      {' · '}
                      <a
                        href={s.production_evidence_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-accent hover:underline"
                      >
                        {evidenceLabel(s.production_evidence_url, s.url)} ↗
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
            </li>
          </Fragment>
        ))}
        {added && addedAt === -1 ? <AddedEntry added={added} /> : null}
      </ol>
    </div>
  );
}
