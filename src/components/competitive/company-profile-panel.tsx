'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { Spinner } from '@/components/ui/spinner';

type FieldEvidence = { url: string; quote: string } | { manual: true } | { guessed: true };
export type ProfileEvidence = Partial<Record<'name' | 'description' | 'headquarters', FieldEvidence>>;

export type CompanyProfileData = {
  id: string;
  website: string | null;
  description: string | null;
  headquarters: string | null;
  evidence: ProfileEvidence;
  status: 'pending' | 'running' | 'complete' | 'failed' | null;
  notes: string | null;
  error: string | null;
  profiledAt: string | null;
};

const POLL_MS = 4000;

/** "from tateandlyle.com/about" (hover: the quote), "edited by hand", or nothing. */
function Source({ evidence }: { evidence: FieldEvidence | undefined }) {
  if (!evidence) return null;
  if ('manual' in evidence) return <span className="text-xs text-muted"> · edited by hand</span>;
  if (!('url' in evidence)) return null;
  let label = evidence.url;
  try {
    const u = new URL(evidence.url);
    label = `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    // keep the URL
  }
  return (
    <span className="text-xs text-muted">
      {' '}
      · from{' '}
      <a
        href={evidence.url}
        target="_blank"
        rel="noopener noreferrer"
        title={`“${evidence.quote}”`}
        className="hover:text-accent hover:underline"
      >
        {label}
      </a>
    </span>
  );
}

/**
 * A company's profile from its website: description and headquarters (each
 * with the page it came from), what the last run found, Refresh profile,
 * and hand edits (kept by later refreshes). Polls while a run is going.
 */
export function CompanyProfilePanel({ company }: { company: CompanyProfileData }) {
  const router = useRouter();
  const running = company.status === 'pending' || company.status === 'running';
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(company.description ?? '');
  const [headquarters, setHeadquarters] = useState(company.headquarters ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  async function refresh() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/companies/${company.id}/profile`, {
        method: 'POST',
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setMessage(body.error ?? `Refresh failed (${res.status})`);
      router.refresh();
    } catch {
      setMessage('Refresh failed: network error');
    }
    setBusy(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const changed: Record<string, string> = {};
    if (description.trim() !== (company.description ?? '')) changed.description = description;
    if (headquarters.trim() !== (company.headquarters ?? '')) changed.headquarters = headquarters;
    try {
      if (Object.keys(changed).length > 0) {
        const res = await fetch(`/api/companies/${company.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(changed),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(body.error ?? `Save failed (${res.status})`);
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  const button = 'rounded border border-border px-2 py-1 text-xs hover:text-accent disabled:opacity-50';
  const input = 'w-full rounded border border-border bg-background px-2 py-1 text-sm';

  return (
    <section className="mt-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Profile</h2>
        {running ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Spinner /> Building profile from the website…
          </span>
        ) : company.profiledAt ? (
          <span className="text-xs text-muted">
            from the website,{' '}
            {new Date(company.profiledAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        ) : null}
        <span className="ml-auto flex gap-2">
          {!editing ? (
            <button
              type="button"
              className={button}
              onClick={() => {
                setDescription(company.description ?? '');
                setHeadquarters(company.headquarters ?? '');
                setEditing(true);
              }}
              disabled={busy}
            >
              Edit
            </button>
          ) : null}
          {company.website ? (
            <button
              type="button"
              className={button}
              onClick={refresh}
              disabled={busy}
              title="Read the website again. Fields edited by hand are kept."
            >
              {running ? 'Restart' : company.status ? 'Refresh profile' : 'Build profile'}
            </button>
          ) : null}
        </span>
      </div>

      {editing ? (
        <form onSubmit={save} className="mt-3 space-y-2">
          <label className="block text-xs text-muted">
            Description
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={600}
              className={input}
              disabled={busy}
            />
          </label>
          <label className="block text-xs text-muted">
            Headquarters
            <input
              value={headquarters}
              onChange={(e) => setHeadquarters(e.target.value)}
              maxLength={120}
              placeholder="City, Country"
              className={input}
              disabled={busy}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className={button} disabled={busy}>
              Save
            </button>
            <button type="button" className={`${button} text-muted`} onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-muted">Edited fields are kept when the profile is refreshed.</p>
        </form>
      ) : (
        <dl className="mt-3 space-y-2 text-sm">
          <div>
            <dt className="text-xs text-muted">Description</dt>
            <dd>
              {company.description ?? (
                <span className="text-muted">{running ? '…' : 'Not stated on the pages read.'}</span>
              )}
              <Source evidence={company.description ? company.evidence.description : undefined} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Headquarters</dt>
            <dd>
              {company.headquarters ?? (
                <span className="text-muted">{running ? '…' : 'Not stated on the pages read.'}</span>
              )}
              <Source evidence={company.headquarters ? company.evidence.headquarters : undefined} />
            </dd>
          </div>
        </dl>
      )}

      {!running && company.status === 'failed' && company.error ? (
        <p className="mt-3 text-sm text-red-300">Profile run failed: {company.error}</p>
      ) : null}
      {!running && company.notes ? <p className="mt-3 text-xs text-muted">Last run: {company.notes}</p> : null}
      {message ? <p className="mt-2 text-sm text-red-300">{message}</p> : null}
    </section>
  );
}

/** The newsroom the profile run found, with a button to follow it. */
export function NewsroomSuggestion({ companyId, url }: { companyId: string; url: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function follow() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/companies/${companyId}/newsroom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Follow failed (${res.status})`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  return (
    <div className="mt-2 text-sm">
      <span className="text-muted">Suggested newsroom: </span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
        {url}
      </a>{' '}
      <button
        type="button"
        onClick={follow}
        disabled={busy}
        className="ml-1 inline-flex items-center gap-1.5 rounded border border-border px-2 py-0.5 text-xs hover:text-accent disabled:opacity-50"
      >
        {busy ? <Spinner /> : null}
        {busy ? 'Following (reads it once)…' : 'Follow newsroom'}
      </button>
      {error ? <p className="mt-1 text-sm text-red-300">{error}</p> : null}
    </div>
  );
}
