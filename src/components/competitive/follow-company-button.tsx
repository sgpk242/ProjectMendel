'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** ☆ Follow / ★ Following a company (not its newsroom). */
export function FollowCompanyButton({ companyId, followed }: { companyId: string; followed: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/companies/${companyId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ followed: !followed }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? 'Couldn’t save');
    }
    setSaving(false);
    router.refresh();
  }

  return (
    <span className="inline-flex items-baseline gap-1">
      <button
        onClick={toggle}
        disabled={saving}
        title={followed ? 'Stop following this company' : 'Follow this company'}
        className={`rounded border px-2 py-0.5 text-xs disabled:opacity-50 ${
          followed
            ? 'border-accent bg-accent/15 font-medium text-accent'
            : 'border-border text-muted hover:border-accent/60 hover:text-accent'
        }`}
      >
        {followed ? '★ Following' : '☆ Follow'}
      </button>
      {error && <span className="text-xs text-red-400">{error}</span>}
    </span>
  );
}
