'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';
import type { DirectoryNewsroom } from '@/lib/company-directory';
import { formatLastRun } from '@/lib/feed/last-run';

type Candidate = { url: string; title: string | null; via: 'website' | 'search' };

type RunBody = {
  added?: number;
  classified?: number;
  errors?: string[];
  error?: string;
};

function describeRun(ok: boolean, body: RunBody): string {
  if (!ok) return body.error ?? 'Failed';
  const added = body.added ?? 0;
  const parts = [`${added} new ${added === 1 ? 'post' : 'posts'} in the Sources Feed`];
  if (body.errors?.length) parts.push(`Errors: ${body.errors.join('; ')}`);
  return parts.join('. ');
}

/** Short label for a newsroom URL: host plus path. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

/**
 * Follow a company's newsroom (paste a URL or Find one, then confirm), or,
 * once followed, run it now or unfollow. New posts go to the Sources Feed.
 */
export function NewsroomControl({ companyId, newsroom }: { companyId: string; newsroom: DirectoryNewsroom | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState<'find' | 'follow' | 'run' | 'unfollow' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function find() {
    setBusy('find');
    setMessage(null);
    try {
      const res = await fetch(`/api/companies/${companyId}/newsroom/find`, { method: 'POST' });
      const body = (await res.json().catch(() => ({}))) as { candidates?: Candidate[]; error?: string };
      if (!res.ok) setMessage(body.error ?? `Find failed (${res.status})`);
      else {
        setCandidates(body.candidates ?? []);
        if (body.candidates?.length && !url) setUrl(body.candidates[0].url);
      }
    } catch {
      setMessage('Find failed: network error');
    }
    setBusy(null);
  }

  async function follow(e: React.FormEvent) {
    e.preventDefault();
    setBusy('follow');
    setMessage(null);
    try {
      const res = await fetch(`/api/companies/${companyId}/newsroom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const body = (await res.json().catch(() => ({}))) as RunBody & { feedUrl?: string | null };
      if (res.ok) {
        const via = body.feedUrl ? 'Following through its RSS feed' : 'Following (reading the page; no RSS feed found)';
        setMessage(`${via}. ${describeRun(true, body)}`);
        setOpen(false);
        setCandidates(null);
        setUrl('');
      } else setMessage(describeRun(false, body));
    } catch {
      setMessage('Follow failed: network error');
    }
    setBusy(null);
    router.refresh();
  }

  async function run() {
    if (!newsroom) return;
    setBusy('run');
    setMessage(null);
    try {
      const res = await fetch('/api/feed/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queryId: newsroom.queryId }),
      });
      setMessage(describeRun(res.ok, (await res.json().catch(() => ({}))) as RunBody));
    } catch {
      setMessage('Run failed: network error');
    }
    setBusy(null);
    router.refresh();
  }

  async function unfollow() {
    setBusy('unfollow');
    setMessage(null);
    const res = await fetch(`/api/companies/${companyId}/newsroom`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) setMessage('Unfollow failed');
    setBusy(null);
    router.refresh();
  }

  if (newsroom) {
    return (
      <div className="mt-1.5 text-xs text-muted">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Newsroom:</span>
          <a href={newsroom.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
            {shortUrl(newsroom.url)} ↗
          </a>
          <span className="rounded bg-surface-alt px-1.5 py-0.5">{newsroom.feedUrl ? 'RSS' : 'page'}</span>
          <span title={newsroom.lastRunAt ?? undefined}>
            {newsroom.lastRunAt ? `Last run: ${formatLastRun(newsroom.lastRunAt)}` : formatLastRun(null)}
          </span>
          <button
            onClick={run}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-accent hover:bg-accent/10 disabled:opacity-50"
          >
            {busy === 'run' ? (
              <>
                <Spinner /> Running…
              </>
            ) : (
              '▶ Run'
            )}
          </button>
          <button
            onClick={unfollow}
            disabled={busy !== null}
            className="rounded px-2 py-0.5 hover:text-foreground disabled:opacity-50"
          >
            Unfollow
          </button>
        </div>
        {message && <p className="mt-1">{message}</p>}
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-1.5 text-xs">
        <button onClick={() => setOpen(true)} className="text-muted hover:text-accent">
          + Follow newsroom
        </button>
        {message && <p className="mt-1 text-muted">{message}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={follow} className="mt-2 rounded border border-border/60 p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Newsroom or press page URL (or its RSS feed)"
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 text-sm"
        />
        <button
          type="button"
          onClick={find}
          disabled={busy !== null}
          className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-muted hover:text-foreground disabled:opacity-50"
        >
          {busy === 'find' ? (
            <>
              <Spinner /> Finding…
            </>
          ) : (
            'Find'
          )}
        </button>
        <button
          type="submit"
          disabled={busy !== null || !url}
          className="inline-flex items-center gap-1 rounded bg-accent px-2 py-1 font-medium text-white disabled:opacity-50"
        >
          {busy === 'follow' ? (
            <>
              <Spinner /> Following…
            </>
          ) : (
            'Follow'
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setCandidates(null);
          }}
          className="px-1 text-muted hover:text-foreground"
        >
          Cancel
        </button>
      </div>
      {candidates && (
        <div className="mt-2 space-y-1">
          {candidates.length === 0 ? (
            <p className="text-muted">No newsroom found. Paste its URL instead.</p>
          ) : (
            <>
              <p className="text-muted">Pick one, check it&apos;s the right page, then Follow:</p>
              {candidates.map((c) => (
                <label key={c.url} className="flex items-center gap-2">
                  <input type="radio" name="candidate" checked={url === c.url} onChange={() => setUrl(c.url)} />
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    {shortUrl(c.url)} ↗
                  </a>
                  <span className="text-muted">
                    {c.title ? `${c.title} · ` : ''}
                    {c.via === 'website' ? 'on its website' : 'web search'}
                  </span>
                </label>
              ))}
            </>
          )}
        </div>
      )}
      <p className="mt-2 text-muted">
        The first read adds posts from the last 180 days; after that, only new posts.
      </p>
      {message && <p className="mt-1 text-muted">{message}</p>}
    </form>
  );
}
