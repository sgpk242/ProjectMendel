'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';

/**
 * Add a company from its homepage URL (name optional). On success, opens the
 * company page, where its profile is built in the background.
 */
export function AddCompanyForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setExisting(null);
    try {
      const res = await fetch('/api/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim(), name: name.trim() || null }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
        existing?: { id: string; name: string } | null;
      };
      if (res.ok && body.id) {
        router.push(`/competitive-intelligence/company/${body.id}`);
        return;
      }
      setError(body.error ?? `Couldn't add the company (${res.status})`);
      setExisting(body.existing ?? null);
    } catch {
      setError("Couldn't add the company: network error");
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 rounded border border-border px-3 py-1.5 text-sm hover:text-accent"
      >
        + Add company
      </button>
    );
  }

  const input = 'rounded border border-border bg-background px-2 py-1.5 text-sm';
  return (
    <form onSubmit={submit} className="mt-3 rounded-lg border border-border bg-surface p-4">
      <p className="text-sm text-muted">
        Paste the company&apos;s homepage. Mendel reads its site for a description, its headquarters and the products it
        sells or is developing, and suggests its newsroom.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.example.com"
          className={`${input} min-w-64 flex-1`}
          disabled={busy}
          required
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (optional)"
          className={`${input} w-48`}
          disabled={busy}
        />
        <button
          type="submit"
          disabled={busy || !url.trim()}
          className="inline-flex items-center gap-2 rounded bg-accent px-3 py-1.5 text-sm font-medium text-background disabled:opacity-50"
        >
          {busy ? <Spinner /> : null}
          {busy ? 'Checking the site…' : 'Add company'}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="text-sm text-muted hover:text-foreground"
        >
          Cancel
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-red-300">
          {error}{' '}
          {existing ? (
            <Link href={`/competitive-intelligence/company/${existing.id}`} className="text-accent hover:underline">
              Open {existing.name} →
            </Link>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}
