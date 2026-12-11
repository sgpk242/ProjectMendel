'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import {
  COMPANY_ROLES,
  COMPANY_ROLE_DEFINITIONS,
  COMPANY_ROLE_LABELS,
  type CompanyRole,
} from '@/lib/constants';
import { filterDirectory, type DirectoryCompany, type DirectoryScope } from '@/lib/company-directory';

import { FollowCompanyButton } from './follow-company-button';
import { NewsroomControl } from './newsroom-control';

/**
 * Every company found by ingest or market research, with the products it
 * supplies, buys or develops. A toggle switches between the companies the
 * user follows and all companies found. Search by company or product; filter
 * by role. Companies and their newsrooms are followed from here.
 */
export function CompanyDirectory({ companies }: { companies: DirectoryCompany[] }) {
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<CompanyRole | 'all'>('all');
  const followedCount = companies.filter((c) => c.followed).length;
  // Open on Following once anything is followed; otherwise on All.
  const [scope, setScope] = useState<DirectoryScope>(followedCount > 0 ? 'following' : 'all');
  const visible = useMemo(() => filterDirectory(companies, { query, role, scope }), [companies, query, role, scope]);

  if (companies.length === 0) {
    return (
      <p className="mt-2 text-sm text-muted">
        No companies yet. They&apos;re collected from ingested sources and from Research market on product pages.
      </p>
    );
  }

  const scopes: { value: DirectoryScope; label: string }[] = [
    { value: 'following', label: `Following (${followedCount})` },
    { value: 'all', label: `All companies (${companies.length})` },
  ];

  return (
    <div className="mt-3">
      <div className="mb-3 inline-flex rounded-md border border-border p-0.5" role="tablist">
        {scopes.map((s) => (
          <button
            key={s.value}
            role="tab"
            aria-selected={scope === s.value}
            onClick={() => setScope(s.value)}
            className={`rounded px-3 py-1 text-sm ${
              scope === s.value ? 'bg-accent/20 font-medium text-accent' : 'text-muted hover:text-foreground'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search companies or products…"
          className="w-full rounded border border-border bg-background px-3 py-1.5 text-sm sm:w-72"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as CompanyRole | 'all')}
          className="rounded border border-border bg-white px-2 py-1.5 text-sm text-black"
        >
          <option value="all">All roles</option>
          {COMPANY_ROLES.map((r) => (
            <option key={r} value={r}>
              {COMPANY_ROLE_LABELS[r]}s
            </option>
          ))}
        </select>
        <span className="text-sm text-muted">{visible.length} shown</span>
      </div>

      {visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">
          {scope === 'following' && followedCount === 0
            ? 'You’re not following any companies yet. Switch to All companies and click ☆ Follow on the ones to track.'
            : 'No companies match.'}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border/60 rounded-lg border border-border">
          {visible.map((c) => (
            <li key={c.id} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link href={`/competitive-intelligence/company/${c.id}`} className="font-medium text-accent hover:underline">
                  {c.name}
                </Link>
                <FollowCompanyButton companyId={c.id} followed={c.followed} />
                {c.website ? (
                  <a
                    href={c.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-muted hover:text-accent hover:underline"
                  >
                    website ↗
                  </a>
                ) : null}
                <span className="text-xs text-muted">
                  {c.products.length} {c.products.length === 1 ? 'product' : 'products'}
                </span>
              </div>
              <div className="mt-1.5 space-y-1">
                {COMPANY_ROLES.filter((r) => c.products.some((p) => p.role === r)).map((r) => (
                  <div key={r} className="flex flex-wrap items-baseline gap-1.5 text-sm">
                    <span className="w-20 shrink-0 text-xs text-muted" title={COMPANY_ROLE_DEFINITIONS[r]}>
                      {COMPANY_ROLE_LABELS[r]} of
                    </span>
                    {c.products
                      .filter((p) => p.role === r)
                      .map((p) => (
                        <Link
                          key={`${p.id}-${r}`}
                          href={`/product/${p.id}`}
                          title={p.detail ?? undefined}
                          className="rounded-full border border-border px-2 py-0.5 text-xs text-accent hover:border-accent/60"
                        >
                          {p.name}
                        </Link>
                      ))}
                  </div>
                ))}
              </div>
              <NewsroomControl companyId={c.id} newsroom={c.newsroom} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
