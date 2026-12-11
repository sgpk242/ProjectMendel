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
  /** The substance reads like a family of products, not one product. */
  looksLikeCategory?: boolean;
};

/** A class in the pickers: `label` is its full path. */
export type ReviewClassOption = { id: string; label: string };

/**
 * GRAS notices the model was 40–70% sure belong on the class map, or for
 * which it proposed a new class. Approving one (in an existing class, or a
 * class added for it) enters its product and company; deleting one stops
 * tracking it (a later check may pick it up again).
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
  return (
    <li className="rounded-md border border-border/60 p-3">
      <p className="text-sm">
        <a href={grasNoticeUrl(notice.grn)} target="_blank" rel="noreferrer" className="text-accent hover:underline">
          GRN {notice.grn}
        </a>{' '}
        <span className="font-medium">{notice.substance}</span>
        {notice.notifier ? <span className="text-muted"> · {notice.notifier}</span> : null}
        {notice.looksLikeCategory ? <CategoryBadge /> : null}
      </p>
      {notice.intendedUse ? <p className="mt-1 text-xs text-muted">{notice.intendedUse}</p> : null}
      <ClassReviewControls
        endpoint={`/api/gras/${notice.grn}/review`}
        classes={classes}
        rootId={rootId}
        classId={notice.classId}
        confidence={notice.confidence}
        proposed={notice.proposed}
        deleteTitle="Stop tracking this notice. A later GRAS check may pick it up again."
        approved={(data) =>
          `Approved in ${data.className}: ${data.match === 'company' ? 'recorded on your company' : 'company and product added'}.`
        }
      />
    </li>
  );
}

/**
 * The model's closest class (and any class it proposed), then the actions:
 * approve in a class, add a class and approve, or delete. Posts
 * `{ action, classId | newClass }` to `endpoint`.
 */
export function ClassReviewControls({
  endpoint,
  classes,
  rootId,
  classId: suggestedClassId,
  confidence,
  proposed,
  deleteTitle,
  approved,
}: {
  endpoint: string;
  classes: ReviewClassOption[];
  rootId: string;
  classId: string | null;
  confidence: number | null;
  proposed: ReviewNotice['proposed'];
  deleteTitle: string;
  approved: (data: { match?: string; className?: string | null }) => string;
}) {
  const router = useRouter();
  const label = (id: string | null) => classes.find((c) => c.id === id)?.label ?? id;
  const [classId, setClassId] = useState(suggestedClassId ?? classes[0]?.id ?? '');
  const [newName, setNewName] = useState(proposed?.name ?? '');
  const [parentId, setParentId] = useState(proposed?.parentId ?? suggestedClassId ?? rootId);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(body: object) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { match?: string; className?: string | null; error?: string; errors?: string[] };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setResult(
        data.className
          ? `${approved(data)}${data.errors?.length ? ` (${data.errors.join('; ')})` : ''}`
          : 'Deleted: no longer tracked.',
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
    <>
      <p className="mt-2 text-xs text-muted">
        Model&apos;s closest class:{' '}
        {suggestedClassId ? (
          <>
            <Link href={`/product-class-tree#${suggestedClassId}`} className="text-foreground hover:underline">
              {label(suggestedClassId)}
            </Link>{' '}
            ({Math.round((confidence ?? 0) * 100)}% sure it belongs on the tree)
          </>
        ) : (
          'none'
        )}
        {proposed ? (
          <>
            {' '}
            · proposed new class <span className="text-foreground">“{proposed.name}”</span> under{' '}
            {proposed.parentId === rootId ? 'the root' : label(proposed.parentId)}
            {proposed.reason ? ` (${proposed.reason})` : ''}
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
              Approve in this class
            </button>
            <button
              type="button"
              className={`${button} text-muted`}
              disabled={busy}
              onClick={() => send({ action: 'dismiss' })}
              title={deleteTitle}
            >
              Delete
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
              Add class and approve
            </button>
          </div>
          {error ? <p className="text-sm text-red-300">{error}</p> : null}
        </div>
      )}
    </>
  );
}

/** Marks a review item whose name reads like a family of products. */
export function CategoryBadge() {
  return (
    <span
      title="This name reads like a family of products, not one product. Usually best deleted."
      className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-300"
    >
      Looks like a category
    </span>
  );
}
