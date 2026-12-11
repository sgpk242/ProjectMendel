import Link from 'next/link';

import { CompoundMergeReview } from '@/components/maintenance/compound-merge-review';
import { GrasClassReview, type ReviewNotice } from '@/components/maintenance/gras-class-review';
import { MarketTagRunner } from '@/components/maintenance/market-tag-runner';
import { MoleculeClassRunner } from '@/components/maintenance/molecule-class-runner';
import { ProductClassRunner } from '@/components/maintenance/product-class-runner';
import { ReextractRunner } from '@/components/maintenance/reextract-runner';
import { ResearchRunner } from '@/components/maintenance/research-runner';
import { buildMergePlan } from '@/lib/compound-merge';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { loadClassMap } from '@/lib/product-classes/store';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

/** One-off data maintenance tasks: each previews before it writes. */
export default async function MaintenancePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // compounds_status null = compounds were extracted the legacy way (first
  // 12K characters only); failed = the full-text stage errored; complete
  // with compounds_error = some batches failed (partially extracted);
  // production_status null = extracted before brands, molecule classes and
  // production routes were collected.
  const { data: sources } = await supabase
    .from('sources')
    .select('id, title, url, compounds_status, compounds_error, production_status')
    .eq('ingest_status', 'complete')
    .or(
      'compounds_status.is.null,compounds_status.eq.failed,and(compounds_status.eq.complete,compounds_error.not.is.null),production_status.is.null',
    )
    .order('captured_at', { ascending: true });

  const mergePlan = await buildMergePlan(supabase);

  const [{ count: untaggedCount }, { count: unclassifiedCount }, { count: unresearchedCount }] = await Promise.all([
    supabase.from('product_ideas').select('id', { count: 'exact', head: true }).is('market', null),
    supabase.from('product_ideas').select('id', { count: 'exact', head: true }).is('molecule_class', null),
    supabase
      .from('product_ideas')
      .select('id', { count: 'exact', head: true })
      .gte('interest_rating', 1)
      .is('researched_at', null),
  ]);

  // Product class map (025): the GRAS review queue and the products backfill.
  let classes: { notices: ReviewNotice[]; options: { id: string; label: string }[]; rootId: string; pending: number } | null = null;
  let classSchemaError: string | null = null;
  try {
    const { map } = await loadClassMap(supabase);
    const [{ data: pendingNotices, error: noticeError }, { count: pendingProducts, error: countError }] = await Promise.all([
      supabase
        .from('gras_notices')
        .select('grn, substance, intended_use, notifier, class_id, class_confidence, proposed_class')
        .eq('review_status', 'pending')
        .order('grn', { ascending: false }),
      supabase
        .from('product_ideas')
        .select('id', { count: 'exact', head: true })
        .is('classified_at', null)
        .or('interest_rating.is.null,interest_rating.gte.1'),
    ]);
    if (noticeError) throw new QueryError(noticeError);
    if (countError) throw new QueryError(countError);
    classes = {
      rootId: map.rootId,
      options: map.list.map((c) => ({ id: c.id, label: c.path.join(' › ') })),
      pending: pendingProducts ?? 0,
      notices: (pendingNotices ?? []).map((n) => ({
        grn: n.grn,
        substance: n.substance,
        intendedUse: n.intended_use,
        notifier: n.notifier,
        classId: n.class_id,
        confidence: n.class_confidence,
        proposed: (n.proposed_class ?? null) as ReviewNotice['proposed'],
      })),
    };
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
    classSchemaError = err.message;
  }

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Maintenance</h1>
      <p className="mt-2 text-sm text-muted">
        Run these in order: each step works best on the data the previous one cleaned up. A step with
        nothing left to do says so; skip it.
      </p>

      <section id="gras-review" className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">Review GRAS notice classes</h2>
        <p className="mt-1 text-sm text-muted">
          GRAS notices the model couldn&apos;t place in the{' '}
          <Link href="/product-class-tree" className="text-accent hover:underline">
            Product Class Tree
          </Link>{' '}
          with at least 70% confidence, or for which it proposed a new class. Place each in a class, add a
          new class to the map, or dismiss it. A notice placed in a watched class from a company you
          don&apos;t track yet adds the company and product.
        </p>
        <div className="mt-4">
          {classes ? (
            <GrasClassReview notices={classes.notices} classes={classes.options} rootId={classes.rootId} />
          ) : (
            <SchemaBehindNotice message={classSchemaError ?? ''} />
          )}
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 1.</span> Merge duplicate compounds
        </h2>
        <p className="mt-1 text-sm text-muted">
          Compounds are now matched by PubChem ID, so synonyms (&ldquo;Reb M&rdquo; and
          &ldquo;rebaudioside M&rdquo;) count as one. This merges the duplicates already in your
          library.
        </p>
        <div className="mt-4">
          <CompoundMergeReview plan={mergePlan} />
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 2.</span> Tag compounds as industrial or pharma
        </h2>
        <p className="mt-1 text-sm text-muted">
          The Product Idea Radar toggles between industrial and pharma compounds. New compounds are
          tagged during extraction; this tags the ones already in your library. You can change any
          tag on the compound&apos;s product page. Run it after merging duplicates.
        </p>
        <div className="mt-4">
          <MarketTagRunner untagged={untaggedCount ?? 0} />
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 3.</span> Classify molecule categories
        </h2>
        <p className="mt-1 text-sm text-muted">
          Each compound gets a molecule category (small molecule, protein, enzyme…), which decides
          where its description comes from: PubChem for small molecules, otherwise Wikipedia or the
          source&apos;s own description. New compounds are classified during extraction; this
          classifies the ones already in your library. You can change any category on the
          compound&apos;s product page. Run it after merging duplicates.
        </p>
        <div className="mt-4">
          <MoleculeClassRunner unclassified={unclassifiedCount ?? 0} />
        </div>
      </section>

      <section id="product-classes" className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 4.</span> Classify products into the class map
        </h2>
        <p className="mt-1 text-sm text-muted">
          Places each product in the{' '}
          <Link href="/product-class-tree" className="text-accent hover:underline">
            Product Class Tree
          </Link>{' '}
          by end use (a product can sit in several classes), rated products first; de-listed ones are
          skipped. New products are classified after extraction; this covers the ones already in your
          library. Classes you set by hand on a product page are never replaced.
        </p>
        <div className="mt-4">
          {classes ? <ProductClassRunner pending={classes.pending} /> : <SchemaBehindNotice message={classSchemaError ?? ''} />}
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 5.</span> Re-extract compounds from full text
        </h2>
        <p className="mt-1 text-sm text-muted">
          Re-runs compound extraction over each source&apos;s full text, one source at a time. It
          covers sources read the old way (first 12,000 characters only), sources whose extraction
          failed or was partial, and every source extracted before brand names, molecule categories
          and production routes were collected. For each compound without a production route it
          also follows the article&apos;s relevant links and runs a web search, so expect a few
          minutes per source. Existing compound links are kept; new ones are added. Apply the
          merges above first, so re-extracted compounds land on the merged rows.
        </p>
        <div className="mt-4">
          <ReextractRunner
            sources={(sources ?? []).map((s) => ({
              id: s.id,
              title: s.title || s.url,
              state:
                s.compounds_status === 'failed'
                  ? ('failed' as const)
                  : s.compounds_status === 'complete' && s.compounds_error
                    ? ('partial' as const)
                    : s.compounds_status === 'complete'
                      ? ('no-routes' as const)
                      : ('legacy' as const),
            }))}
          />
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold tracking-tight">
          <span className="text-accent">Step 6.</span> Research rated products
        </h2>
        <p className="mt-1 text-sm text-muted">
          Researches market size, growth rate and main regions, suppliers and buyers, and applications from
          the web for each product you&apos;ve rated 1–5 that hasn&apos;t been researched yet, highest-rated
          first. Each product takes a few minutes on Groq&apos;s free tier. A product whose research fails
          is skipped; use Research again on its page.
        </p>
        <div className="mt-4">
          <ResearchRunner pending={unresearchedCount ?? 0} />
        </div>
      </section>
    </PageShell>
  );
}
