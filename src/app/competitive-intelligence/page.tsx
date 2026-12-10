import { CompanyDirectory } from '@/components/competitive/company-directory';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { buildDirectory, type DirectoryCompany } from '@/lib/company-directory';
import { loadAll } from '@/lib/supabase/load-all';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Companies with the products they supply, buy or develop. */
async function loadDirectory(supabase: Supabase): Promise<DirectoryCompany[]> {
  const [companies, links, products] = await Promise.all([
    loadAll((from, to) => supabase.from('companies').select('id, name, website').order('name').range(from, to)),
    loadAll((from, to) =>
      supabase
        .from('product_companies')
        .select('company_id, product_idea_id, role, detail, source_id')
        .range(from, to),
    ),
    loadAll((from, to) => supabase.from('product_ideas').select('id, name, interest_rating').range(from, to)),
  ]);
  // De-listed products (rating 0) are left out of the directory.
  const names = new Map(products.filter((p) => p.interest_rating !== 0).map((p) => [p.id, p.name]));
  return buildDirectory(companies, links, names);
}

/** Tools planned for this page; each becomes a working section when built. */
const PLANNED = [
  {
    title: 'GRAS notice scraper',
    description:
      'Pulls new FDA GRAS notices (notifier, substance, intended use, FDA response) and links them to products and companies, so a competitor’s regulatory filings show up as they happen.',
  },
  {
    title: 'Competitor sitemap monitor',
    description:
      'Watches competitors’ sitemaps and flags new, removed or changed pages as possible signs of internal work: a new product slug, a hiring page for a fermentation scale-up, a product that quietly disappears.',
  },
];

export default async function CompetitiveIntelligencePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let companies: DirectoryCompany[] = [];
  let schemaError: string | null = null;
  try {
    companies = await loadDirectory(supabase);
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
    schemaError = err.message;
  }

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Competitive Intelligence</h1>
      <p className="mt-2 text-muted">Tracking what competitors are doing from public signals.</p>

      <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">Companies</h2>
      <p className="mt-1 text-sm text-muted">
        Suppliers, buyers and developers of your products, found in ingested sources and by market research.
      </p>
      {schemaError ? <SchemaBehindNotice message={schemaError} /> : <CompanyDirectory companies={companies} />}

      <h2 className="mt-10 text-base font-semibold tracking-tight text-muted">Planned</h2>
      <div className="mt-3 space-y-4">
        {PLANNED.map((tool) => (
          <section key={tool.title} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight">{tool.title}</h3>
              <span className="rounded-full bg-surface-alt px-2 py-0.5 text-xs text-muted">Planned</span>
            </div>
            <p className="mt-1 text-sm text-muted">{tool.description}</p>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
