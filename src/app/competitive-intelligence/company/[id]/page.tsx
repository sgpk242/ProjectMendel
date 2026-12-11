import Link from 'next/link';

import {
  CompanyProfilePanel,
  NewsroomSuggestion,
  type ProfileEvidence,
} from '@/components/competitive/company-profile-panel';
import { FollowCompanyButton } from '@/components/competitive/follow-company-button';
import { GrasNotices, type GrasNoticeRow } from '@/components/competitive/gras-notices';
import { NewsroomControl } from '@/components/competitive/newsroom-control';
import { EvidenceLink } from '@/components/product/evidence-link';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import type { DirectoryNewsroom } from '@/lib/company-directory';
import { buildCompanyProfile, type CompanyLink } from '@/lib/company-profile';
import { loadGrasNotices } from '@/lib/gras/load';
import {
  COMPANY_ROLE_DEFINITIONS,
  COMPANY_ROLE_LABELS,
  FEED_ITEM_STATUS_LABELS,
  FEED_SIGNAL_DEFINITIONS,
  FEED_SIGNAL_LABELS,
} from '@/lib/constants';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

/** Newsroom posts shown on the page; the rest are on the Sources Feed. */
const NEWSROOM_POSTS = 15;

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * A company under Competitive Intelligence: its products by role with
 * evidence, the sources that evidence came from, and its newsroom (follow,
 * run, recent posts).
 */
export default async function CompanyPage({ params }: PageProps<'/competitive-intelligence/company/[id]'>) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // RLS hides other users' companies, so a missing row is "not found".
  const { data: company, error } = await supabase
    .from('companies')
    .select(
      'id, name, website, followed_at, description, headquarters, profile_evidence, profile_status, profile_notes, profile_error, profiled_at, suggested_newsroom_url',
    )
    .eq('id', id)
    .maybeSingle();

  if (isMissingSchemaError(error)) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">Company</h1>
        <SchemaBehindNotice message={error!.message} />
      </PageShell>
    );
  }

  if (!company) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">Company not found</h1>
        <p className="mt-2 text-muted">It may have been removed, or it belongs to a different account.</p>
        {error ? <p className="mt-2 text-sm text-red-400">{error.message}</p> : null}
        <Link href="/competitive-intelligence" className="mt-6 inline-block text-sm text-accent hover:underline">
          ← Competitive Intelligence
        </Link>
      </PageShell>
    );
  }

  const [linksRes, newsroomRes] = await Promise.all([
    supabase
      .from('product_companies')
      .select('id, product_idea_id, role, detail, source_id, evidence_url, quote')
      .eq('company_id', id),
    supabase.from('feed_queries').select('id, query_text, feed_url, last_run_at').eq('company_id', id).maybeSingle(),
  ]);

  const schemaError = [linksRes.error, newsroomRes.error].find((e) => isMissingSchemaError(e));
  if (schemaError) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
        <SchemaBehindNotice message={schemaError.message} />
      </PageShell>
    );
  }

  const links = (linksRes.data ?? []) as CompanyLink[];
  const productIds = [...new Set(links.map((l) => l.product_idea_id))];
  const sourceIds = [...new Set(links.map((l) => l.source_id).filter((s): s is string => Boolean(s)))];
  const newsroomQuery = newsroomRes.data;

  const [productsRes, sourcesRes, postsRes] = await Promise.all([
    productIds.length > 0
      ? supabase.from('product_ideas').select('id, name, interest_rating').in('id', productIds)
      : Promise.resolve({ data: [] as { id: string; name: string; interest_rating: number | null }[] }),
    sourceIds.length > 0
      ? supabase.from('sources').select('id, title, published_date, captured_at').in('id', sourceIds)
      : Promise.resolve({ data: [] as { id: string; title: string | null; published_date: string | null; captured_at: string }[] }),
    newsroomQuery
      ? supabase
          .from('feed_items')
          .select('id, title, url, published_date, signal_type, signal_note, status, ingested_source_id')
          .eq('feed_query_id', newsroomQuery.id)
          .order('published_date', { ascending: false, nullsFirst: false })
          .limit(NEWSROOM_POSTS)
      : Promise.resolve({ data: [] }),
  ]);

  // De-listed products (rating 0) are left out, as in the directory.
  const productNames = new Map(
    (productsRes.data ?? []).filter((p) => p.interest_rating !== 0).map((p) => [p.id, p.name]),
  );
  const sources = sourcesRes.data ?? [];
  const profile = buildCompanyProfile(links, productNames, sources);
  const sourceTitles = new Map(sources.map((s) => [s.id, s.title]));
  const newsroom: DirectoryNewsroom | null = newsroomQuery
    ? {
        queryId: newsroomQuery.id,
        url: newsroomQuery.query_text,
        feedUrl: newsroomQuery.feed_url,
        lastRunAt: newsroomQuery.last_run_at,
      }
    : null;
  const posts = postsRes.data ?? [];

  // Before migration 024 there are no GRAS notices; the section just stays empty.
  let grasNotices: GrasNoticeRow[] = [];
  try {
    grasNotices = await loadGrasNotices(supabase, company.id);
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
  }

  return (
    <PageShell email={user?.email}>
      <Link href="/competitive-intelligence" className="text-sm text-muted hover:text-accent">
        ← Competitive Intelligence
      </Link>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3">
        <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
        <FollowCompanyButton companyId={company.id} followed={Boolean(company.followed_at)} />
        {company.website ? (
          <a
            href={company.website}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-muted hover:text-accent hover:underline"
          >
            website ↗
          </a>
        ) : null}
      </div>

      <CompanyProfilePanel
        company={{
          id: company.id,
          website: company.website,
          description: company.description,
          headquarters: company.headquarters,
          evidence: (company.profile_evidence ?? {}) as ProfileEvidence,
          status: company.profile_status,
          notes: company.profile_notes,
          error: company.profile_error,
          profiledAt: company.profiled_at,
        }}
      />

      <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">Newsroom</h2>
      {!newsroom && company.suggested_newsroom_url ? (
        <NewsroomSuggestion companyId={company.id} url={company.suggested_newsroom_url} />
      ) : null}
      <NewsroomControl companyId={company.id} newsroom={newsroom} />
      {newsroom &&
        (posts.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No posts in the feed yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {posts.map((p) => (
              <li key={p.id} className="text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                    {p.title}
                  </a>
                  {p.published_date && <span className="text-xs text-muted">{formatDate(p.published_date)}</span>}
                  {p.signal_type && (
                    <span
                      title={FEED_SIGNAL_DEFINITIONS[p.signal_type]}
                      className="rounded bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent"
                    >
                      {FEED_SIGNAL_LABELS[p.signal_type]}
                    </span>
                  )}
                  {p.ingested_source_id ? (
                    <Link href={`/source/${p.ingested_source_id}`} className="text-xs text-muted hover:text-accent">
                      in library →
                    </Link>
                  ) : (
                    <span className="text-xs text-muted">{FEED_ITEM_STATUS_LABELS[p.status]}</span>
                  )}
                </div>
                {p.signal_note && <p className="text-xs text-muted">{p.signal_note}</p>}
              </li>
            ))}
            <li>
              <Link href="/feed" className="text-xs text-muted hover:text-accent">
                Triage in the Sources Feed →
              </Link>
            </li>
          </ul>
        ))}

      <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">Products</h2>
      {profile.byRole.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No products linked yet.</p>
      ) : (
        <div className="mt-2 grid gap-4 sm:grid-cols-3">
          {profile.byRole.map(({ role, products }) => (
            <div key={role}>
              <h3 className="text-xs text-muted" title={COMPANY_ROLE_DEFINITIONS[role]}>
                {COMPANY_ROLE_LABELS[role]} of ({products.length})
              </h3>
              <ul className="mt-1 space-y-1.5">
                {products.map((p) => (
                  <li key={p.id} className="text-sm">
                    <Link href={`/product/${p.product_idea_id}`} className="font-medium text-accent hover:underline">
                      {p.productName}
                    </Link>
                    <span className="block text-xs text-muted">
                      {p.detail ? `${p.detail} · ` : null}
                      <EvidenceLink
                        sourceId={p.source_id}
                        sourceTitle={sourceTitles.get(p.source_id ?? '') ?? null}
                        url={p.evidence_url}
                        quote={p.quote}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {grasNotices.length > 0 && (
        <>
          <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">GRAS notices</h2>
          <GrasNotices notices={grasNotices} showCompanyColumn={false} />
        </>
      )}

      <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">Sources</h2>
      {profile.sources.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No ingested sources cite this company yet.</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm">
          {profile.sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="w-24 shrink-0 text-xs text-muted">{formatDate(s.date)}</span>
              <Link href={`/source/${s.id}`} className="text-accent hover:underline">
                {s.title || 'Untitled'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
