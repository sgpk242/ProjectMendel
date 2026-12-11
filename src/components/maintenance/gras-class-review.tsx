'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { grasNoticeUrl } from '@/lib/gras/fda';

export type ReviewNotice = {
  grn: number;
  substance: string;
  intendedUse: string | null;
  notifier: string | null;
  classId: string | null;
  confidence: number | null;
  proposed: { name: string; parentId: string; reason: string | null } | null;
};

/** A class in the pickers: `label` is its full path. */
export type ReviewClassOption = { id: string; label: string };

/**
 * GRAS notices the model couldn't place in the class map with confidence
 * (below 70%, or it proposed a new class). Each is placed in a class, a new
 * class is added for it, or it's dismissed.
 */
export function GrasClassReview({
  notices,
  classes,
  rootId,
}: {
  notices: ReviewNotice[];
  classes: ReviewClassOption[];
  rootId: string;
}) {
  if (notices.length === 0) return <p className="text-sm text-muted">No GRAS notices waiting for review.</p>;
  return (
    <ul className="space-y-4">
      {notices.map((n) => (
        <ReviewItem key={n.grn} notice={n} classes={classes} rootId={rootId} />
      ))}
    </ul>
  );
}

function ReviewItem({ notice, classes, rootId }: { notice: ReviewNotice; classes: ReviewClassOption[]; rootId: string }) {
  const router = useRouter();
  const label = (id: string | null) => classes.find((c) => c.id === id)?.label ?? id;
  const [classId, setClassId] = useState(notice.classId ?? classes[0]?.id ?? '');
  const [newName, setNewName] = useState(notice.proposed?.name ?? '');
  const [parentId, setParentId] = useState(notice.proposed?.parentId ?? notice.classId ?? rootId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(body: object) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/gras/${notice.grn}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { match?: string; className?: string | null; error?: string; errors?: string[] };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setResult(
        data.className
          ? `Placed in ${data.className}${
              data.match === 'family' ? ': company and product added' : data.match === 'company' ? ': recorded on your company' : ''
            }.${data.errors?.length ? ` (${data.errors.join('; ')})` : ''}`
          : 'Dismissed.',
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  const selectClass = 'max-w-full rounded border border-border bg-background px-2 py-1 text-sm';
  const button = 'rounded border border-border px-2 py-1 text-sm hover:text-foreground disabled:opacity-50';

  return (
    <li className="rounded-md border border-border/60 p-3">
      <p className="text-sm">
        <a href={grasNoticeUrl(notice.grn)} target="_blank" rel="noreferrer" className="text-accent hover:underline">
          GRN {notice.grn}
        </a>{' '}
        <span className="font-medium">{notice.substance}</span>
        {notice.notifier ? <span className="text-muted"> · {notice.notifier}</span> : null}
      </p>
      {notice.intendedUse ? <p className="mt-1 text-xs text-muted">{notice.intendedUse}</p> : null}
      <p className="mt-2 text-xs text-muted">
        Model&apos;s best class:{' '}
        {notice.classId ? (
          <>
            <Link href={`/product-class-tree#${notice.classId}`} className="text-foreground hover:underline">
              {label(notice.classId)}
            </Link>{' '}
            ({Math.round((notice.confidence ?? 0) * 100)}% sure)
          </>
        ) : (
          'none'
        )}
        {notice.proposed ? (
          <>
            {' '}
            · proposed new class <span className="text-foreground">“{notice.proposed.name}”</span> under{' '}
            {notice.proposed.parentId === rootId ? 'the root' : label(notice.proposed.parentId)}
            {notice.proposed.reason ? ` (${notice.proposed.reason})` : ''}
          </>
        ) : null}
      </p>

      {result ? (
        <p className="mt-2 text-sm text-accent">{result}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className={selectClass} disabled={busy}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <button type="button" className={button} disabled={busy || !classId} onClick={() => send({ action: 'use', classId })}>
              Use class
            </button>
            <button type="button" className={`${button} text-muted`} disabled={busy} onClick={() => send({ action: 'dismiss' })}>
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New class name"
              className="rounded border border-border bg-background px-2 py-1 text-sm"
              disabled={busy}
            />
            <span className="text-xs text-muted">under</span>
            <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={selectClass} disabled={busy}>
              <option value={rootId}>(new end-use branch)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={button}
              disabled={busy || !newName.trim()}
              onClick={() => send({ action: 'add', newClass: { name: newName, parentId } })}
            >
              Add class to the map
            </button>
          </div>
          {error ? <p className="text-sm text-red-300">{error}</p> : null}
        </div>
      )}
    </li>
  );
}
