'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export type ProductClassChip = {
  id: string;
  /** "Infant & Medical Nutrition › Human Milk Oligosaccharides". */
  label: string;
  /** The model was below the 70% cut-off. */
  uncertain: boolean;
  manual: boolean;
};

/**
 * The product's classes in the class map, as chips linking to the tree.
 * ✕ removes one; "+ class" adds one by hand. Hand edits are never replaced
 * by a model run.
 */
export function ProductClasses({
  productId,
  classes,
  options,
}: {
  productId: string;
  classes: ProductClassChip[];
  options: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: 'POST' | 'DELETE', classId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/product-ideas/${productId}/classes`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
      setAdding(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  const taken = new Set(classes.map((c) => c.id));

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">Classes</span>
      {classes.length === 0 && !adding ? <span className="text-xs text-muted">Not classified yet</span> : null}
      {classes.map((c) => (
        <span
          key={c.id}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs"
          title={c.manual ? 'Set by hand' : c.uncertain ? 'The model was less than 70% sure' : 'Set by the model'}
        >
          <Link href={`/product-class-tree#${c.id}`} className="hover:underline">
            {c.label}
          </Link>
          {c.uncertain ? <span className="text-yellow-300">(uncertain)</span> : null}
          <button
            type="button"
            onClick={() => send('DELETE', c.id)}
            disabled={busy}
            className="text-muted hover:text-foreground disabled:opacity-50"
            aria-label={`Remove ${c.label}`}
          >
            ✕
          </button>
        </span>
      ))}
      {adding ? (
        <select
          autoFocus
          defaultValue=""
          disabled={busy}
          onChange={(e) => e.target.value && send('POST', e.target.value)}
          className="max-w-80 rounded-md border border-border bg-white px-2 py-1 text-xs text-black"
        >
          <option value="">Choose a class…</option>
          {options
            .filter((o) => !taken.has(o.id))
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
        </select>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="text-xs text-accent hover:underline">
          + class
        </button>
      )}
      {error ? <span className="text-xs text-red-300">{error}</span> : null}
    </div>
  );
}
