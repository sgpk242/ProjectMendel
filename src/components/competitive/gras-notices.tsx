'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { GRAS_MATCH_LABELS, type GrasMatch } from '@/lib/constants';
import { formatLastRun } from '@/lib/feed/last-run';
import { grasNoticeUrl } from '@/lib/gras/fda';

export type GrasNoticeRow = {
  grn: number;
  substance: string;
  notifier: string | null;
  intendedUse: string | null;
  fdaLetter: string | null;
  letterUrl: string | null;
  closureDate: string | null;
  match: GrasMatch;
  /** Name of the notice's class in the class map (for older notices, the product family). */
  family: string | null;
  classId: string | null;
  needsReview: boolean;
  companyId: string | null;
  productId: string | null;
  productName: string | null;
};

const MATCH_STYLES: Record<GrasMatch, string> = {
  company: 'bg-accent/15 text-accent',
  family: 'bg-emerald-500/15 text-emerald-400',
  none: 'bg-surface-alt text-muted',
};

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * FDA GRAS notices: "Check GRAS notices" reads the newest 50, and every
 * notice tracked is listed: on a company you track, a new company added
 * because the notice fits the product class map, or waiting for class
 * review on /maintenance. Notices that don't fit the map aren't stored.
 */
/** The last "Check GRAS notices": when, its one-line result, or its error. */
export type GrasLastCheck = { checkedAt: string; message: string | null; error: string | null };

export function GrasNotices({
  notices,
  showCompanyColumn = true,
  lastCheck = null,
}: {
  notices: GrasNoticeRow[];
  showCompanyColumn?: boolean;
  lastCheck?: GrasLastCheck | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reviewLink, setReviewLink] = useState(false);
  const [matchedOnly, setMatchedOnly] = useState(false);

  async function check() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/gras/check', { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string; needReview?: number };
      setMessage(res.ok ? (body.message ?? 'Done') : (body.error ?? `Check failed (${res.status})`));
      setReviewLink(res.ok && (body.needReview ?? 0) > 0);
    } catch {
      setMessage('Check failed: network error');
    }
    setBusy(false);
    router.refresh();
  }

  const shown = matchedOnly ? notices.filter((n) => n.needsReview) : notices;
  const reviewCount = notices.filter((n) => n.needsReview).length;

  return (
    <div className="mt-3">
      {showCompanyColumn && (
        <p className="mb-2 text-xs text-muted">
          {lastCheck ? (
            <>
              Last checked: {formatLastRun(lastCheck.checkedAt)}
              {lastCheck.error ? (
                <span className="text-red-300"> · failed: {lastCheck.error}</span>
              ) : lastCheck.message ? (
                <> · {lastCheck.message}</>
              ) : null}
            </>
          ) : (
            'Never checked'
          )}
        </p>
      )}
      {showCompanyColumn && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={check}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {busy && <Spinner />}
            {busy ? 'Checking FDA…' : 'Check GRAS notices'}
          </button>
          {notices.length > 0 && (
            <div className="flex rounded-md border border-border text-xs">
              <button
                type="button"
                onClick={() => setMatchedOnly(false)}
                className={`px-2.5 py-1 ${!matchedOnly ? 'bg-surface-alt text-foreground' : 'text-muted'}`}
              >
                All ({notices.length})
              </button>
              <button
                type="button"
                onClick={() => setMatchedOnly(true)}
                className={`border-l border-border px-2.5 py-1 ${matchedOnly ? 'bg-surface-alt text-foreground' : 'text-muted'}`}
              >
                Needs review ({reviewCount})
              </button>
            </div>
          )}
          {message && (
            <p className="text-sm text-muted">
              {message}
              {reviewLink && (
                <>
                  {' '}
                  <Link href="/maintenance#gras-review" className="text-accent hover:underline">
                    Review them →
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {notices.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          {showCompanyColumn ? 'No notices checked yet.' : 'No GRAS notices from this company.'}
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-border">
                <th className="py-1.5 pr-3 font-normal">GRN</th>
                <th className="py-1.5 pr-3 font-normal">Substance</th>
                {showCompanyColumn && <th className="py-1.5 pr-3 font-normal">Notifier</th>}
                <th className="py-1.5 pr-3 font-normal">FDA</th>
                <th className="py-1.5 font-normal">In Mendel</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((n) => (
                <tr key={n.grn} className="border-b border-border/50 align-top">
                  <td className="py-2 pr-3">
                    <a href={grasNoticeUrl(n.grn)} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                      {n.grn}
                    </a>
                  </td>
                  <td className="py-2 pr-3" title={n.intendedUse ?? undefined}>
                    {n.substance}
                  </td>
                  {showCompanyColumn && (
                    <td className="py-2 pr-3">
                      {n.companyId ? (
                        <Link href={`/competitive-intelligence/company/${n.companyId}`} className="text-accent hover:underline">
                          {n.notifier ?? 'company'}
                        </Link>
                      ) : (
                        <span className="text-muted">{n.notifier ?? '—'}</span>
                      )}
                    </td>
                  )}
                  <td className="py-2 pr-3 text-xs">
                    {n.letterUrl ? (
                      <a href={n.letterUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">
                        {n.fdaLetter} ↗
                      </a>
                    ) : (
                      <span className="text-muted">{n.fdaLetter ?? 'Pending'}</span>
                    )}
                    {n.closureDate && <span className="block text-muted">{formatDate(n.closureDate)}</span>}
                  </td>
                  <td className="py-2 text-xs">
                    {n.needsReview ? (
                      <Link
                        href="/maintenance#gras-review"
                        className="rounded bg-yellow-500/15 px-1.5 py-0.5 font-medium text-yellow-300 hover:underline"
                        title="The model wasn't sure of its class: review it on Maintenance"
                      >
                        Needs review
                      </Link>
                    ) : (
                      <span className={`rounded px-1.5 py-0.5 font-medium ${MATCH_STYLES[n.match]}`}>
                        {GRAS_MATCH_LABELS[n.match]}
                      </span>
                    )}
                    {n.classId && n.family && (
                      <Link href={`/product-class-tree#${n.classId}`} className="mt-1 block text-muted hover:text-accent hover:underline">
                        {n.family}
                      </Link>
                    )}
                    {n.productId && n.productName && (
                      <Link href={`/product/${n.productId}`} className="mt-1 block text-accent hover:underline">
                        {n.productName}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
