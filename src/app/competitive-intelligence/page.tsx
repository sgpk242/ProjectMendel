import { PageShell } from '@/components/ui/page-shell';
import { createClient } from '@/lib/supabase/server';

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

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Competitive Intelligence</h1>
      <p className="mt-2 text-muted">Tracking what competitors are doing from public signals.</p>

      <h2 className="mt-8 text-sm font-semibold tracking-tight text-muted">Planned</h2>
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
