import Link from 'next/link';

import { ActivityTimeline, type ActivityItem } from '@/components/product/activity-timeline';
import { AddCompanyForm } from '@/components/product/add-company-form';
import { AliasList, type AliasItem } from '@/components/product/alias-list';
import { DeleteProductButton } from '@/components/product/delete-product-button';
import { DelistButton, RelistButton } from '@/components/product/delist-button';
import { EvidenceLink } from '@/components/product/evidence-link';
import { InterestRating } from '@/components/product/interest-rating';
import { MarketPicker } from '@/components/product/market-picker';
import { MoleculeClassPicker } from '@/components/product/molecule-class-picker';
import { ProductClasses, type ProductClassChip } from '@/components/product/product-classes';
import { ProductNoteEditor } from '@/components/product/product-note-editor';
import { RefreshDescriptionButton } from '@/components/product/refresh-description-button';
import { RemoveButton } from '@/components/product/remove-button';
import { ResearchButton } from '@/components/product/research-button';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { loadClassMap } from '@/lib/product-classes/store';
import { CLASS_CONFIDENCE_THRESHOLD, classLabel } from '@/lib/product-classes/tree';
import { countNameUsage } from '@/lib/compound-names';
import {
  APPLICATION_CATEGORIES,
  APPLICATION_CATEGORY_LABELS,
  COMPANY_ROLES,
  COMPANY_ROLE_DEFINITIONS,
  COMPANY_ROLE_LABELS,
  PRODUCTION_METHOD_DEFINITIONS,
  PRODUCTION_METHOD_LABELS,
} from '@/lib/constants';
import { activityDate, addedEvent, latestDate, sortActivity, type AddedEvent } from '@/lib/product-activity';
import { normalizeName } from '@/lib/pubchem';
import { refreshReference } from '@/lib/product-reference';
import {
  formatPctRange,
  formatUsdM,
  formatUsdRange,
  formatYears,
  summarizeMarket,
} from '@/lib/research/market-summary';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

const REFERENCE_LABELS: Record<string, string> = {
  pubchem: 'PubChem',
  wikipedia: 'Wikipedia',
  source: 'From source',
};

export default async function ProductPage({ params }: PageProps<'/product/[id]'>) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // RLS hides rows the signed-in user doesn't own, so a missing row here
  // means either a bad id or someone else's product idea — both render the
  // same not-found state, same convention as the source detail page.
  const { product, error: productError } = await loadProduct(supabase, id);

  if (isMissingSchemaError(productError)) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">Product Details</h1>
        <SchemaBehindNotice message={productError!.message} />
      </PageShell>
    );
  }

  if (!product) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">Product not found</h1>
        <p className="mt-2 text-muted">
          It may have been deleted, or it belongs to a different account.
        </p>
        <Link href="/dashboard" className="mt-6 inline-block text-sm text-accent hover:underline">
          ← Back to dashboard
        </Link>
      </PageShell>
    );
  }

  const [references, aliasRows, intel, productClasses] = await Promise.all([
    loadReferencingSources(supabase, id),
    loadAliases(supabase, id),
    loadMarketIntel(supabase, id),
    loadProductClasses(supabase, id),
  ]);
  const market = summarizeMarket(intel.estimates);
  const added = await loadAddedEvent(supabase, id, product.created_at, references);
  const lastActivity = latestDate([references[0] ? activityDate(references[0]) : null, added.date]);

  // Look the description up on first visit and cache it. null = never looked
  // up; '' = looked up, nothing found. A wrong one is replaced with Refresh.
  let reference = {
    extract: product.reference_extract,
    url: product.reference_url,
    source: product.reference_source,
  };
  if (product.reference_extract === null) {
    try {
      const fresh = await refreshReference(supabase, id);
      reference = { extract: fresh?.extract ?? '', url: fresh?.url ?? null, source: fresh?.source ?? null };
    } catch {
      reference = { extract: '', url: null, source: null };
    }
  }

  const usage = countNameUsage(references);
  const aliases: AliasItem[] = aliasRows.map((a) => ({
    id: a.id,
    alias: a.alias,
    kind: a.kind,
    sourceCount: usage.get(normalizeName(a.alias)) ?? 0,
  }));

  const routed = references.filter((r) => r.production_method);
  const methods = [...new Set(routed.map((r) => r.production_method!))];

  return (
    <PageShell email={user?.email}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">Product Details</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{product.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted">Interest</span>
              {product.interest_rating === 0 ? (
                <span className="text-xs text-muted">De-listed</span>
              ) : (
                <InterestRating productId={product.id} rating={product.interest_rating} />
              )}
            </div>
            <MarketPicker productId={product.id} market={product.market} />
            <MoleculeClassPicker productId={product.id} moleculeClass={product.molecule_class} />
          </div>
          {productClasses ? (
            <div className="mt-2">
              <ProductClasses productId={product.id} classes={productClasses.chips} options={productClasses.options} />
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {product.interest_rating === 0 ? (
            <RelistButton productId={product.id} />
          ) : (
            <DelistButton productId={product.id} />
          )}
          <DeleteProductButton productId={product.id} name={product.name} />
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface p-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">Market size</dt>
          <dd className="mt-0.5">
            {market?.current ? (
              <>
                ~{formatUsdRange(market.current)}
                {market.categoryLabel ? <span className="text-xs text-yellow-300"> (category)</span> : null}
              </>
            ) : (
              <span className="text-muted">{product.researched_at ? 'Not found' : 'Not researched'}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Growth (CAGR)</dt>
          <dd className="mt-0.5">{market?.cagr ? `~${formatPctRange(market.cagr)}` : <span className="text-muted">—</span>}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Suppliers / buyers found</dt>
          <dd className="mt-0.5">
            {intel.companies.filter((c) => c.role === 'supplier').length} /{' '}
            {intel.companies.filter((c) => c.role === 'buyer').length}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Sources · last activity</dt>
          <dd className="mt-0.5">
            {references.length}
            {lastActivity ? (
              <span className="text-muted">
                {' · '}
                {new Date(`${lastActivity}T00:00:00`).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            ) : null}
          </dd>
        </div>
      </dl>

      <div className="mt-5">
        <h2 className="text-base font-semibold tracking-tight text-muted">Notes</h2>
        <div className="mt-2">
          <ProductNoteEditor productId={product.id} notes={product.notes} />
        </div>
      </div>

      <div className="mt-6">
        <h2 className="flex items-baseline gap-3 text-base font-semibold tracking-tight text-muted">
          Description
          {reference.url ? (
            <a
              href={reference.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-normal text-accent hover:underline"
            >
              {REFERENCE_LABELS[reference.source ?? ''] ?? 'Reference'} ↗
            </a>
          ) : reference.source ? (
            <span className="text-xs font-normal">{REFERENCE_LABELS[reference.source]}</span>
          ) : null}
          <RefreshDescriptionButton productId={product.id} />
        </h2>
        {reference.extract ? (
          <p className="mt-2 text-sm leading-relaxed text-foreground">{reference.extract}</p>
        ) : (
          <p className="mt-2 text-sm text-muted">No description found.</p>
        )}
      </div>

      <div className="mt-6">
        <h2 className="flex flex-wrap items-baseline gap-3 text-base font-semibold tracking-tight text-muted">
          Market
          <ResearchButton productId={product.id} researched={product.researched_at !== null} />
          {product.researched_at ? (
            <span className="text-xs font-normal">
              Researched {new Date(product.researched_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
          ) : null}
        </h2>
        {product.research_status === 'failed' && product.research_error ? (
          <p className="mt-2 text-xs text-red-400">Last research failed: {product.research_error}</p>
        ) : null}
        {market ? (
          <div className="mt-2 rounded-lg border border-border bg-surface p-4">
            {market.categoryLabel ? (
              <p className="mb-2 text-xs text-yellow-300">
                Category-level figures for &ldquo;{market.categoryLabel}&rdquo;: no market size is published for
                this product itself.
              </p>
            ) : null}
            <p className="text-sm text-foreground">
              {market.current ? (
                <>
                  <span className="text-lg font-semibold">{formatUsdRange(market.current)}</span>
                  {market.currentYears ? <span className="text-muted"> in {formatYears(market.currentYears)}</span> : null}
                </>
              ) : (
                <span className="text-muted">No USD market size stated</span>
              )}
              {market.forecast ? (
                <>
                  {' → '}
                  <span className="font-semibold">{formatUsdRange(market.forecast)}</span>
                  {market.forecastYears ? <span className="text-muted"> by {formatYears(market.forecastYears)}</span> : null}
                </>
              ) : null}
              {market.cagr ? (
                <>
                  {' · '}
                  <span className="font-semibold">{formatPctRange(market.cagr)}</span>
                  <span className="text-muted"> CAGR</span>
                </>
              ) : null}
            </p>
            <p className="mt-1 text-xs text-muted">
              Range across {market.count} {market.count === 1 ? 'estimate' : 'estimates'}; report firms define markets
              differently, so figures aren&apos;t averaged.
            </p>
            {market.regions.length > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted">Main markets</span>
                {market.regions.slice(0, 8).map((r) => (
                  <span
                    key={r}
                    className={`rounded-full border px-2 py-0.5 text-xs ${
                      r.toLowerCase() === market.largestRegion?.toLowerCase()
                        ? 'border-accent/60 font-medium text-accent'
                        : 'border-border text-foreground'
                    }`}
                    title={r.toLowerCase() === market.largestRegion?.toLowerCase() ? 'Largest region' : undefined}
                  >
                    {r}
                  </span>
                ))}
              </div>
            ) : null}
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-muted hover:text-foreground">
                All estimates ({intel.estimates.length})
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-normal">Publisher</th>
                      <th className="py-1 pr-3 font-normal">Size</th>
                      <th className="py-1 pr-3 font-normal">Forecast</th>
                      <th className="py-1 pr-3 font-normal">CAGR</th>
                      <th className="py-1 pr-3 font-normal">Regions</th>
                      <th className="py-1 font-normal">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {intel.estimates.map((e) => (
                      <tr key={e.id} className="border-t border-border/50 align-top" title={e.quote ?? undefined}>
                        <td className="py-1 pr-3">
                          {e.publisher ?? '—'}
                          {e.published_year ? <span className="text-muted"> ({e.published_year})</span> : null}
                          {e.scope === 'category' ? <span className="text-yellow-300"> · category</span> : null}
                        </td>
                        <td className="py-1 pr-3">
                          {e.base_value_usd_m !== null
                            ? `${formatUsdM(e.base_value_usd_m)}${e.base_year ? ` (${e.base_year})` : ''}`
                            : (e.value_original ?? '—')}
                        </td>
                        <td className="py-1 pr-3">
                          {e.forecast_value_usd_m !== null
                            ? `${formatUsdM(e.forecast_value_usd_m)}${e.forecast_year ? ` (${e.forecast_year})` : ''}`
                            : '—'}
                        </td>
                        <td className="py-1 pr-3">{e.cagr_pct !== null ? `${e.cagr_pct}%` : '—'}</td>
                        <td className="py-1 pr-3">{e.geographies.join(', ') || '—'}</td>
                        <td className="py-1">
                          <EvidenceLink sourceId={null} sourceTitle={null} url={e.evidence_url} quote={e.quote} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">
            {product.researched_at
              ? 'No published market size found for this product or its category.'
              : 'Not researched yet. Research looks for market size, growth rate and main regions, plus suppliers, buyers and applications.'}
          </p>
        )}
      </div>

      <div className="mt-6">
        <h2 className="text-base font-semibold tracking-tight text-muted">Also known as</h2>
        <div className="mt-2">
          <AliasList
            productId={product.id}
            name={product.name}
            pinned={product.product_name_pinned}
            aliases={aliases}
          />
        </div>
      </div>

      <div className="mt-6">
        <h2 className="text-base font-semibold tracking-tight text-muted">How it&apos;s made</h2>
        {methods.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {methods.map((m) => (
              <span
                key={m}
                title={PRODUCTION_METHOD_DEFINITIONS[m]}
                className="rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-medium text-accent"
              >
                {PRODUCTION_METHOD_LABELS[m]}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">
            No production route found yet. Routes are looked for when a source is ingested or re-extracted.
          </p>
        )}
      </div>

      <div className="mt-6">
        <h2 className="text-base font-semibold tracking-tight text-muted">Applications</h2>
        {intel.applications.length > 0 ? (
          <div className="mt-2 space-y-2">
            {APPLICATION_CATEGORIES.filter((c) => intel.applications.some((a) => a.category === c)).map((category) => (
              <div key={category}>
                <h3 className="text-xs text-muted">{APPLICATION_CATEGORY_LABELS[category]}</h3>
                <ul className="mt-1 space-y-0.5">
                  {intel.applications
                    .filter((a) => a.category === category)
                    .map((a) => (
                      <li key={a.id} className="flex items-baseline gap-2 text-sm">
                        <span>{a.application}</span>
                        <span className="text-xs text-muted">
                          <EvidenceLink
                            sourceId={a.source_id}
                            sourceTitle={intel.sourceTitles.get(a.source_id ?? '') ?? null}
                            url={a.evidence_url}
                            quote={a.quote}
                          />
                        </span>
                        <RemoveButton
                          url={`/api/product-ideas/${product.id}/applications/${a.id}`}
                          label="Remove this application"
                        />
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">None found yet. Collected from ingested sources and market research.</p>
        )}
      </div>

      <div className="mt-6">
        <h2 className="text-base font-semibold tracking-tight text-muted">Suppliers and buyers</h2>
        {intel.companies.length > 0 ? (
          <div className="mt-2 grid gap-4 sm:grid-cols-3">
            {COMPANY_ROLES.map((role) => {
              const list = intel.companies.filter((c) => c.role === role);
              return (
                <div key={role}>
                  <h3 className="text-xs text-muted" title={COMPANY_ROLE_DEFINITIONS[role]}>
                    {COMPANY_ROLE_LABELS[role]}s ({list.length})
                  </h3>
                  {list.length > 0 ? (
                    <ul className="mt-1 space-y-1.5">
                      {list.map((c) => (
                        <li key={c.id} className="text-sm">
                          <span className="flex items-baseline gap-2">
                            <Link
                              href={`/competitive-intelligence/company/${c.company_id}`}
                              className="font-medium text-accent hover:underline"
                            >
                              {c.companyName}
                            </Link>
                            <RemoveButton
                              url={`/api/product-ideas/${product.id}/companies/${c.id}`}
                              label={`Remove ${c.companyName} as ${COMPANY_ROLE_LABELS[role].toLowerCase()}`}
                            />
                          </span>
                          <span className="block text-xs text-muted">
                            {c.detail ? `${c.detail} · ` : null}
                            <EvidenceLink
                              sourceId={c.source_id}
                              sourceTitle={intel.sourceTitles.get(c.source_id ?? '') ?? null}
                              url={c.evidence_url}
                              quote={c.quote}
                            />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-muted">None yet</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">None found yet. Collected from ingested sources and market research.</p>
        )}
        <AddCompanyForm productId={product.id} />
      </div>

      <div className="mt-6">
        <h2 className="text-base font-semibold tracking-tight text-muted">Activity</h2>
        <ActivityTimeline items={references} added={added} />
      </div>
    </PageShell>
  );
}

async function loadProduct(supabase: Supabase, id: string) {
  const { data, error } = await supabase
    .from('product_ideas')
    .select(
      'id, name, notes, interest_rating, reference_extract, reference_url, reference_source, market, molecule_class, product_name_pinned, research_status, research_error, researched_at, created_at',
    )
    .eq('id', id)
    .maybeSingle();
  return { product: data, error };
}

async function loadMarketIntel(supabase: Supabase, productId: string) {
  const [estimates, companies, applications] = await Promise.all([
    supabase
      .from('market_estimates')
      .select('*')
      .eq('product_idea_id', productId)
      .order('published_year', { ascending: false, nullsFirst: false }),
    supabase
      .from('product_companies')
      .select('id, company_id, role, detail, source_id, evidence_url, quote')
      .eq('product_idea_id', productId)
      .order('created_at'),
    supabase
      .from('product_applications')
      .select('id, category, application, source_id, evidence_url, quote')
      .eq('product_idea_id', productId)
      .order('created_at'),
  ]);

  const companyIds = [...new Set((companies.data ?? []).map((c) => c.company_id))];
  const sourceIds = [
    ...new Set(
      [...(companies.data ?? []), ...(applications.data ?? [])]
        .map((r) => r.source_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const [names, titles] = await Promise.all([
    companyIds.length > 0
      ? supabase.from('companies').select('id, name').in('id', companyIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    sourceIds.length > 0
      ? supabase.from('sources').select('id, title, url').in('id', sourceIds)
      : Promise.resolve({ data: [] as { id: string; title: string | null; url: string }[] }),
  ]);
  const nameById = new Map((names.data ?? []).map((c) => [c.id, c.name]));

  return {
    estimates: estimates.data ?? [],
    companies: (companies.data ?? [])
      .map((c) => ({ ...c, companyName: nameById.get(c.company_id) ?? 'Unknown company' }))
      .sort((a, b) => a.companyName.localeCompare(b.companyName)),
    applications: applications.data ?? [],
    sourceTitles: new Map((titles.data ?? []).map((s) => [s.id, s.title || s.url])),
  };
}

/**
 * The day the product was added to Mendel and what added it: the source,
 * GRAS notice or company-website link recorded at that moment. GRAS notices
 * are skipped on a database without migration 024.
 */
async function loadAddedEvent(
  supabase: Supabase,
  productId: string,
  createdAt: string,
  references: { id: string; title: string | null; captured_at: string }[],
): Promise<AddedEvent> {
  const [notices, siteLinks] = await Promise.all([
    supabase.from('gras_notices').select('grn, notifier, first_seen_at').eq('product_idea_id', productId),
    supabase
      .from('product_companies')
      .select('company_id, created_at')
      .eq('product_idea_id', productId)
      .eq('found_by', 'company_profile'),
  ]);
  const companyIds = [...new Set((siteLinks.data ?? []).map((l) => l.company_id))];
  const { data: companies } = companyIds.length
    ? await supabase.from('companies').select('id, name').in('id', companyIds)
    : { data: [] as { id: string; name: string }[] };
  const companyName = new Map((companies ?? []).map((c) => [c.id, c.name]));

  return addedEvent(createdAt, [
    ...references.map((r) => ({ kind: 'source' as const, at: r.captured_at, sourceId: r.id, title: r.title })),
    ...(notices.data ?? []).map((n) => ({ kind: 'gras' as const, at: n.first_seen_at, grn: n.grn, notifier: n.notifier })),
    ...(siteLinks.data ?? []).map((l) => ({
      kind: 'company' as const,
      at: l.created_at,
      companyId: l.company_id,
      companyName: companyName.get(l.company_id) ?? 'a company',
    })),
  ]);
}

async function loadAliases(supabase: Supabase, productId: string) {
  const { data } = await supabase
    .from('product_aliases')
    .select('id, alias, kind')
    .eq('product_idea_id', productId);
  return data ?? [];
}

async function loadReferencingSources(
  supabase: Supabase,
  productId: string,
): Promise<(ActivityItem & { names_used: string[] })[]> {
  const { data: links } = await supabase
    .from('source_product_ideas')
    .select('source_id, context, names_used, production_method, production_detail, production_evidence_url')
    .eq('product_idea_id', productId);

  if (!links || links.length === 0) return [];

  const { data: sources } = await supabase
    .from('sources')
    .select('id, title, url, published_date, captured_at, signal_type')
    .in(
      'id',
      links.map((l) => l.source_id),
    );

  const byId = new Map((sources ?? []).map((s) => [s.id, s]));
  return sortActivity(
    links
      .filter((l) => byId.has(l.source_id))
      .map((l) => {
        const source = byId.get(l.source_id)!;
        return {
          id: l.source_id,
          title: source.title,
          url: source.url,
          published_date: source.published_date,
          captured_at: source.captured_at,
          signal_type: source.signal_type,
          context: l.context,
          names_used: l.names_used,
          production_method: l.production_method,
          production_detail: l.production_detail,
          production_evidence_url: l.production_evidence_url,
        };
      }),
  );
}

/**
 * The product's classes in the class map, and every class for the "+ class"
 * picker. Null when the database is missing migration 025 (the rest of the
 * page still works).
 */
async function loadProductClasses(
  supabase: Supabase,
  productId: string,
): Promise<{ chips: ProductClassChip[]; options: { id: string; label: string }[] } | null> {
  try {
    const [{ map }, { data, error }] = await Promise.all([
      loadClassMap(supabase),
      supabase.from('product_idea_classes').select('class_id, confidence, assigned_by, created_at').eq('product_idea_id', productId),
    ]);
    if (error) throw new QueryError(error);
    const rows = (data ?? []).filter((r) => map.byId.has(r.class_id));
    // Highest confidence first; hand-set classes count as certain.
    rows.sort((a, b) => (b.assigned_by === 'manual' ? 1 : (b.confidence ?? 0)) - (a.assigned_by === 'manual' ? 1 : (a.confidence ?? 0)));
    return {
      chips: rows.map((r) => ({
        id: r.class_id,
        label: classLabel(map, r.class_id),
        manual: r.assigned_by === 'manual',
        uncertain: r.assigned_by !== 'manual' && (r.confidence ?? 0) < CLASS_CONFIDENCE_THRESHOLD,
      })),
      options: map.list.map((c) => ({ id: c.id, label: c.path.join(' › ') })),
    };
  } catch (err) {
    if (err instanceof QueryError && isMissingSchemaError(err)) return null;
    throw err;
  }
}
