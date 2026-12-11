import Link from 'next/link';

import { ProductTable } from '@/components/products/product-table';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { loadClassMap } from '@/lib/product-classes/store';
import { descendantIds } from '@/lib/product-classes/tree';
import { summarizeMarket, type EstimateRow } from '@/lib/research/market-summary';
import type { ProductClassOption, ProductRow } from '@/lib/products-table';
import { latestDate } from '@/lib/product-activity';
import { loadAll } from '@/lib/supabase/load-all';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Every product (compound) in the library: search, filter, compare and
 * rate, including unrated products (only reachable from their sources
 * before) and de-listed ones (restorable here).
 */
export default async function ProductsPage({ searchParams }: PageProps<'/products'>) {
  const { class: classParam } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let rows: ProductRow[] = [];
  let classOptions: ProductClassOption[] = [];
  let schemaError: string | null = null;
  try {
    rows = await loadRows(supabase);
    const { map } = await loadClassMap(supabase);
    classOptions = map.list.map((c) => ({ id: c.id, name: c.name, depth: c.depth, ids: descendantIds(map, c.id) }));
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
    schemaError = err.message;
  }
  const initialClass = typeof classParam === 'string' && classOptions.some((c) => c.id === classParam) ? classParam : null;

  if (schemaError) {
    return (
      <PageShell email={user?.email}>
        <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
        <SchemaBehindNotice message={schemaError} />
      </PageShell>
    );
  }

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
      <p className="mt-2 text-muted">
        Every compound found in your sources. Search by any name or brand, rate, compare, and restore
        de-listed ones. Filter by end use with the{' '}
        <Link href="/product-class-tree" className="text-accent hover:underline">
          Product Class Tree
        </Link>
        .
      </p>
      <div className="mt-6">
        <ProductTable rows={rows} classOptions={classOptions} initialClass={initialClass} />
      </div>
    </PageShell>
  );
}

async function loadRows(supabase: Supabase): Promise<ProductRow[]> {
  const [products, aliases, links, companies, estimates, classes] = await Promise.all([
    loadAll((from, to) =>
      supabase
        .from('product_ideas')
        .select('id, name, interest_rating, market, molecule_class, researched_at, created_at')
        .order('name')
        .range(from, to),
    ),
    loadAll((from, to) =>
      supabase.from('product_aliases').select('product_idea_id, alias').neq('kind', 'pubchem').range(from, to),
    ),
    loadAll((from, to) =>
      supabase.from('source_product_ideas').select('product_idea_id, source_id').range(from, to),
    ),
    loadAll((from, to) => supabase.from('product_companies').select('product_idea_id, role').range(from, to)),
    loadAll((from, to) =>
      supabase
        .from('market_estimates')
        .select(
          'product_idea_id, scope, scope_label, published_year, base_year, base_value_usd_m, forecast_year, forecast_value_usd_m, cagr_pct, geographies, largest_region',
        )
        .range(from, to),
    ),
    loadAll((from, to) => supabase.from('product_idea_classes').select('product_idea_id, class_id').range(from, to)),
  ]);

  const sourceIds = [...new Set(links.map((l) => l.source_id))];
  const sourceDates = new Map<string, string>();
  for (let i = 0; i < sourceIds.length; i += 200) {
    const { data } = await supabase
      .from('sources')
      .select('id, captured_at, published_date')
      .in('id', sourceIds.slice(i, i + 200));
    for (const s of data ?? []) sourceDates.set(s.id, (s.published_date ?? s.captured_at).slice(0, 10));
  }

  const group = <T extends { product_idea_id: string }>(list: T[]) => {
    const byId = new Map<string, T[]>();
    for (const item of list) byId.set(item.product_idea_id, [...(byId.get(item.product_idea_id) ?? []), item]);
    return byId;
  };
  const aliasesById = group(aliases);
  const linksById = group(links);
  const companiesById = group(companies);
  const estimatesById = group(estimates);
  const classesById = group(classes);

  return products.map((p) => {
    const productLinks = linksById.get(p.id) ?? [];
    const dates = productLinks.map((l) => sourceDates.get(l.source_id)).filter((d): d is string => Boolean(d));
    const roles = (companiesById.get(p.id) ?? []).map((c) => c.role);
    const market = summarizeMarket((estimatesById.get(p.id) ?? []) as EstimateRow[]);
    return {
      id: p.id,
      name: p.name,
      aliases: (aliasesById.get(p.id) ?? []).map((a) => a.alias).filter((a) => a !== p.name),
      rating: p.interest_rating,
      market: p.market,
      moleculeClass: p.molecule_class,
      sourceCount: productLinks.length,
      supplierCount: roles.filter((r) => r === 'supplier').length,
      buyerCount: roles.filter((r) => r === 'buyer').length,
      // Being added to Mendel counts as activity (products from GRAS notices or company sites have no sources).
      lastActivity: latestDate([...dates, p.created_at]),
      marketMinUsdM: market?.current?.min ?? null,
      marketMaxUsdM: market?.current?.max ?? null,
      cagrMin: market?.cagr?.min ?? null,
      cagrMax: market?.cagr?.max ?? null,
      categoryLevel: market?.categoryLabel != null,
      researchedAt: p.researched_at,
      classIds: (classesById.get(p.id) ?? []).map((c) => c.class_id),
    };
  });
}
