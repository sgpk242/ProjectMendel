import Link from 'next/link';

import { AddCompanyForm } from '@/components/competitive/add-company-form';
import { CompanyDirectory } from '@/components/competitive/company-directory';
import { GrasNotices, type GrasLastCheck, type GrasNoticeRow } from '@/components/competitive/gras-notices';
import { loadGrasNotices } from '@/lib/gras/load';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { buildDirectory, type DirectoryCompany, type DirectoryNewsroom } from '@/lib/company-directory';
import { loadAll } from '@/lib/supabase/load-all';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Companies with the products they supply, buy or develop, and any followed newsroom. */
async function loadDirectory(supabase: Supabase): Promise<DirectoryCompany[]> {
  const [companies, links, products, newsroomQueries] = await Promise.all([
    loadAll((from, to) => supabase.from('companies').select('id, name, website, followed_at').order('name').range(from, to)),
    loadAll((from, to) =>
      supabase
        .from('product_companies')
        .select('company_id, product_idea_id, role, detail, source_id')
        .range(from, to),
    ),
    loadAll((from, to) => supabase.from('product_ideas').select('id, name, interest_rating').range(from, to)),
    loadAll((from, to) =>
      supabase
        .from('feed_queries')
        // Only newsroom queries name a company (022's check constraint).
        // Filtered on company_id rather than the enum value, so a database
        // without 022 fails on the missing column and gets the notice.
        .select('id, company_id, query_text, feed_url, last_run_at')
        .not('company_id', 'is', null)
        .range(from, to),
    ),
  ]);
  const newsrooms = new Map<string, DirectoryNewsroom>();
  for (const q of newsroomQueries) {
    if (q.company_id) {
      newsrooms.set(q.company_id, { queryId: q.id, url: q.query_text, feedUrl: q.feed_url, lastRunAt: q.last_run_at });
    }
  }
  // De-listed products (rating 0) are left out of the directory.
  const names = new Map(products.filter((p) => p.interest_rating !== 0).map((p) => [p.id, p.name]));
  return buildDirectory(companies, links, names, newsrooms);
}

/** Tools planned for this page; each becomes a working section when built. */
const PLANNED = [
  {
    title: 'Patent scraper',
    description:
      'Tracks new patent filings by the companies you follow and on your products, so R&D direction shows up before launches do.',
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

  // When FDA was last checked (029); a database without 029 shows the notice.
  let grasLastCheck: GrasLastCheck | null = null;
  let grasSchemaErrorFromChecks: string | null = null;
  {
    const { data, error } = await supabase.from('gras_checks').select('checked_at, message, error').maybeSingle();
    if (error && !isMissingSchemaError(error)) throw new QueryError(error);
    if (data) grasLastCheck = { checkedAt: data.checked_at, message: data.message, error: data.error };
    if (error) grasSchemaErrorFromChecks = error.message;
  }
  let grasNotices: GrasNoticeRow[] = [];
  let grasSchemaError: string | null = null;
  try {
    grasNotices = await loadGrasNotices(supabase);
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
    grasSchemaError = err.message;
  }

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Competitive Intelligence</h1>
      <p className="mt-2 text-muted">Tracking what competitors are doing from public signals.</p>

      <h2 className="mt-8 text-base font-semibold tracking-tight text-muted">Companies</h2>
      <p className="mt-1 text-sm text-muted">
        Suppliers, buyers and developers of your products, found in ingested sources and by market research,
        or added here from their homepage. Follow a company&apos;s newsroom to bring its new posts into the
        Sources Feed.
      </p>
      <AddCompanyForm />
      {schemaError ? <SchemaBehindNotice message={schemaError} /> : <CompanyDirectory companies={companies} />}

      <h2 className="mt-10 text-base font-semibold tracking-tight text-muted">GRAS notices</h2>
      <p className="mt-1 text-sm text-muted">
        The newest 50 notices in FDA&apos;s GRAS Notice Inventory, pending ones included. A notice from a company in
        Mendel is recorded on that company as a developer of its product. Other notices are placed in the{' '}
        <Link href="/product-class-tree" className="text-accent hover:underline">
          Product Class Tree
        </Link>
        : a notice from a new company is added, company and product, when the model is at least 70% sure it
        belongs on the tree. Between 40% and 70% it waits for review on{' '}
        <Link href="/maintenance#gras-review" className="text-accent hover:underline">
          Maintenance
        </Link>
        . Below 40% it isn&apos;t stored, and the next check looks at it again.
      </p>
      {grasSchemaError || grasSchemaErrorFromChecks ? (
        <SchemaBehindNotice message={grasSchemaError ?? grasSchemaErrorFromChecks ?? ''} />
      ) : (
        <GrasNotices notices={grasNotices} lastCheck={grasLastCheck} />
      )}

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
