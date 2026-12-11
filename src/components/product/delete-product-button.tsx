'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * Deletes the product and everything attached to it (aliases, classes,
 * companies, market intel, GRAS notices). Unlike De-list, nothing is kept:
 * a later GRAS check or extraction may find it again and add it as new.
 */
export function DeleteProductButton({ productId, name }: { productId: string; name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function handleDelete() {
    if (
      !window.confirm(
        `Delete "${name}"? Its aliases, classes, companies, market research and GRAS notices go with it. A later GRAS check or extraction may add it again. To hide it and keep everything, use De-list instead.`,
      )
    ) {
      return;
    }
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/product-ideas/${productId}`, { method: 'DELETE' });
      if (response.ok) {
        router.push('/products');
        return;
      }
      setError(true);
    } catch {
      setError(true);
    }
    setPending(false);
  }

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={pending}
      className={`rounded-md border px-3 py-1.5 text-sm transition-colors hover:border-red-500 hover:text-red-400 disabled:opacity-50 ${
        error ? 'border-red-500 text-red-400' : 'border-border text-muted'
      }`}
      title="Delete this product and stop tracking it"
    >
      {pending ? 'Deleting…' : error ? 'Delete failed' : 'Delete'}
    </button>
  );
}
