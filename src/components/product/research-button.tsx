'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';

/** Runs market research for a product (a few minutes), then refreshes the page. */
export function ResearchButton({ productId, researched }: { productId: string; researched: boolean }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function handleClick() {
    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/product-ideas/${productId}/research`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { error?: string; warning?: string | null };
      if (!res.ok) setMessage({ text: body.error ?? `Research failed (${res.status})`, error: true });
      else if (body.warning) setMessage({ text: `Done, with warnings: ${body.warning}`, error: false });
      router.refresh();
    } catch {
      setMessage({ text: 'Research failed: network error', error: true });
    } finally {
      setRunning(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={running}
        className="inline-flex items-center gap-1.5 rounded bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
      >
        {running ? (
          <>
            <Spinner /> Researching… (a few minutes)
          </>
        ) : researched ? (
          '↻ Research again'
        ) : (
          'Research market'
        )}
      </button>
      {message ? (
        <span className={`text-xs ${message.error ? 'text-red-400' : 'text-muted'}`}>{message.text}</span>
      ) : null}
    </span>
  );
}
