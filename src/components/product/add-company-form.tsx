'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { COMPANY_ROLES, COMPANY_ROLE_LABELS, type CompanyRole } from '@/lib/constants';

/** Add a supplier, buyer or developer to a product by hand, with a URL as evidence. */
export function AddCompanyForm({ productId }: { productId: string }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [role, setRole] = useState<CompanyRole>('supplier');
  const [detail, setDetail] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/product-ideas/${productId}/companies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, role, evidenceUrl, detail: detail || null }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `Failed (${res.status})`);
      } else {
        setName('');
        setDetail('');
        setEvidenceUrl('');
        router.refresh();
      }
    } catch {
      setError('Failed: network error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        placeholder="Company name"
        className="w-44 rounded border border-border bg-background px-2 py-1"
      />
      <select
        value={role}
        onChange={(e) => setRole(e.target.value as CompanyRole)}
        className="rounded border border-border bg-background px-2 py-1"
      >
        {COMPANY_ROLES.map((r) => (
          <option key={r} value={r}>
            {COMPANY_ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      <input
        type="url"
        value={evidenceUrl}
        onChange={(e) => setEvidenceUrl(e.target.value)}
        required
        placeholder="Evidence URL (page showing this)"
        title="A page showing the company supplies, buys or develops this product"
        className="w-64 rounded border border-border bg-background px-2 py-1"
      />
      <input
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
        placeholder="Detail (optional)"
        className="w-52 rounded border border-border bg-background px-2 py-1"
      />
      <button
        type="submit"
        disabled={saving || !name.trim() || !evidenceUrl.trim()}
        className="rounded bg-accent/10 px-2.5 py-1 font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
      >
        {saving ? 'Adding…' : 'Add company'}
      </button>
      {error ? <span className="text-red-400">{error}</span> : null}
    </form>
  );
}
