'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export type CategoryCandidate = {
  id: string;
  name: string;
  verdict: 'category' | 'possible';
  rated: boolean;
};

/**
 * Products whose name reads like a family of products ("fatty acids",
 * "probiotics", "protein ingredients"). Delete removes the product (its
 * links and notices go with it); Keep marks it as a real product so it
 * isn't listed again.
 */
export function CategoryCleanup({ items }: { items: CategoryCandidate[] }) {
  if (items.length === 0) return <p className="text-sm text-muted">No products look like categories.</p>;
  return (
    <ul className="divide-y divide-border/60">
      {items.map((item) => (
        <CandidateRow key={item.id} item={item} />
      ))}
    </ul>
  );
}

function CandidateRow({ item }: { item: CategoryCandidate }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(method: 'DELETE' | 'PATCH') {
    if (method === 'DELETE' && !window.confirm(`Delete "${item.name}" and everything linked to it?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/product-ideas/${item.id}`, {
        method,
        headers: method === 'PATCH' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'PATCH' ? JSON.stringify({ category_checked: true }) : undefined,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <Link href={`/products/${item.id}`} className="font-medium hover:text-accent hover:underline">
        {item.name}
      </Link>
      <span
        className={`rounded px-1.5 py-0.5 text-xs ${
          item.verdict === 'category' ? 'bg-amber-500/15 text-amber-300' : 'bg-border/60 text-muted'
        }`}
      >
        {item.verdict === 'category' ? 'Looks like a category' : 'Might be a category'}
      </span>
      {item.rated ? <span className="text-xs text-muted">rated</span> : null}
      <span className="ml-auto flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => act('PATCH')}
          title="It's a real product: stop listing it here."
          className="rounded-md border border-border px-2 py-1 text-xs hover:border-accent disabled:opacity-50"
        >
          Keep
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => act('DELETE')}
          title="Delete the product, its links and its GRAS notices."
          className="rounded-md border border-border px-2 py-1 text-xs text-red-400 hover:border-red-400 disabled:opacity-50"
        >
          Delete
        </button>
      </span>
      {error ? <p className="w-full text-xs text-red-300">{error}</p> : null}
    </li>
  );
}
