import { ClassTree, type ClassTreeData } from '@/components/product-classes/class-tree';
import { PageShell } from '@/components/ui/page-shell';
import { SchemaBehindNotice } from '@/components/ui/schema-behind-notice';
import { BASE_TREE, buildClassMap, rollupCounts } from '@/lib/product-classes/tree';
import { loadAll } from '@/lib/supabase/load-all';
import { QueryError, isMissingSchemaError } from '@/lib/supabase/schema-errors';
import { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * The product class map (src/lib/product-classes/tree.json plus classes
 * added from the GRAS review queue), with the products and GRAS notices in
 * each class, and the watch toggles that decide which GRAS notices from
 * unknown companies are added.
 */
export default async function ProductClassTreePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let data: ClassTreeData | null = null;
  let schemaError: string | null = null;
  try {
    data = await loadTreeData(supabase);
  } catch (err) {
    if (!(err instanceof QueryError) || !isMissingSchemaError(err)) throw err;
    schemaError = err.message;
  }

  return (
    <PageShell email={user?.email}>
      <h1 className="text-2xl font-semibold tracking-tight">Product Class Tree</h1>
      <p className="mt-2 max-w-3xl text-muted">
        Biomanufactured products by commercial end use. Products and GRAS notices are placed in these
        classes by the model; a product can sit in several. <strong className="text-foreground">Watch</strong> a
        class to have GRAS notices from companies you don&apos;t track yet added when they land in it
        (watching a branch covers everything under it).
      </p>
      {schemaError ? <SchemaBehindNotice message={schemaError} /> : null}
      {data ? (
        <div className="mt-6">
          <ClassTree data={data} />
        </div>
      ) : null}
    </PageShell>
  );
}

async function loadTreeData(supabase: Supabase): Promise<ClassTreeData> {
  const [additions, watched, products, productClasses, notices] = await Promise.all([
    loadAll((from, to) =>
      supabase.from('product_class_additions').select('class_id, parent_id, name, examples, note, created_at').order('created_at').range(from, to),
    ),
    loadAll((from, to) => supabase.from('watched_product_classes').select('class_id').range(from, to)),
    loadAll((from, to) => supabase.from('product_ideas').select('id, interest_rating').range(from, to)),
    loadAll((from, to) => supabase.from('product_idea_classes').select('product_idea_id, class_id').range(from, to)),
    loadAll((from, to) => supabase.from('gras_notices').select('grn, class_id').not('class_id', 'is', null).range(from, to)),
  ]);

  const additionList = additions.map((a) => ({
    classId: a.class_id,
    parentId: a.parent_id,
    name: a.name,
    examples: a.examples,
    note: a.note,
    createdAt: a.created_at,
  }));
  const map = buildClassMap(additionList);

  // De-listed products are left out of the counts.
  const active = new Set(products.filter((p) => p.interest_rating !== 0).map((p) => p.id));
  const productSets = new Map<string, Set<string>>();
  const classified = new Set<string>();
  for (const pc of productClasses) {
    if (!active.has(pc.product_idea_id) || !map.byId.has(pc.class_id)) continue;
    classified.add(pc.product_idea_id);
    productSets.set(pc.class_id, (productSets.get(pc.class_id) ?? new Set()).add(pc.product_idea_id));
  }
  const noticeSets = new Map<string, Set<string>>();
  for (const n of notices) {
    if (!n.class_id || !map.byId.has(n.class_id)) continue;
    noticeSets.set(n.class_id, (noticeSets.get(n.class_id) ?? new Set()).add(String(n.grn)));
  }

  return {
    description: BASE_TREE.description,
    additions: additionList,
    watched: watched.map((w) => w.class_id).filter((id) => map.byId.has(id)),
    productCounts: Object.fromEntries(rollupCounts(map, productSets)),
    noticeCounts: Object.fromEntries(rollupCounts(map, noticeSets)),
    classifiedProducts: classified.size,
    unclassifiedProducts: active.size - classified.size,
  };
}
