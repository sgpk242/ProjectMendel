import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import type { ClassResult } from '@/lib/product-classes/classify';
import { buildClassMap } from '@/lib/product-classes/tree';
import { fakeSupabase, type Row } from '@/lib/test-utils/fake-supabase';

import type { ReadPage } from './read';
import { resolveCompanyProductReview } from './review';
import { profileNotes, runCompanyProfile } from './run';

const user = 'u1';
const map = buildClassMap();
const now = () => new Date('2026-12-11T12:00:00Z');

const site: Record<string, ReadPage> = {
  'https://www.bonumose.com/': {
    url: 'https://www.bonumose.com/',
    title: 'Home | Bonumose',
    text: 'Bonumose makes rare sugars from starch using enzymes. Our first product is tagatose, sold as Tagatesse. Allulose is in development at pilot scale. We also make kojibiose for research. Our enzymes are made in-house. Starch sugars are made at pilot scale.',
    links: [
      { text: 'About', url: '/about' },
      { text: 'Careers', url: '/careers' },
    ],
  },
  'https://www.bonumose.com/about': {
    url: 'https://www.bonumose.com/about',
    title: 'About',
    text: 'Bonumose Inc. is headquartered in Charlottesville, Virginia, USA.',
    links: [],
  },
};

const modelReply = JSON.stringify({
  name: { value: 'Bonumose', page: 1 },
  description: { text: 'Makes rare sugars from starch with enzymes.', quote: 'Bonumose makes rare sugars from starch using enzymes.', page: 1 },
  headquarters: { city: 'Charlottesville', country: 'USA', quote: 'Bonumose Inc. is headquartered in Charlottesville, Virginia, USA.', page: 2 },
  products: [
    { name: 'Tagatose', brands: ['Tagatesse'], role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse.', page: 1 },
    { name: 'Allulose', role: 'developing', quote: 'Allulose is in development at pilot scale.', page: 1 },
    { name: 'Kojibiose', role: 'sells', quote: 'We also make kojibiose for research.', page: 1 },
    { name: 'Enzymes', role: 'sells', quote: 'Our enzymes are made in-house.', page: 1 },
  ],
});

const cls = (classId: string | null, confidence: number, proposed = false): ClassResult => ({
  classIds: classId ? [classId] : [],
  confidence,
  shortName: null,
  moleculeClass: null,
  proposedClass: proposed ? { name: 'Research sugars', parentId: 'life_science_tools', reason: null } : null,
  isFamily: false,
});

function setup(company: Partial<Row> = {}) {
  const tables: Record<string, Row[]> = {
    companies: [
      {
        id: 'c1',
        user_id: user,
        name: 'Home',
        name_normalized: 'home',
        website: 'https://www.bonumose.com/',
        description: null,
        headquarters: null,
        profile_evidence: { name: { guessed: true } },
        profile_status: 'pending',
        ...company,
      },
    ],
    product_ideas: [{ id: 'p-allu', user_id: user, name: 'allulose', pubchem_cid: 90008 }],
    product_aliases: [],
    product_companies: [],
    product_idea_classes: [],
    company_product_reviews: [],
    feed_queries: [],
  };
  const classify = vi.fn(async (items: { key: string; name: string }[]) => {
    const byName: Record<string, ClassResult> = {
      Tagatose: cls('rare_sugars_polyols', 0.92),
      Kojibiose: cls('rare_sugars_polyols', 0.55, true),
      Enzymes: cls(null, 0.2),
    };
    return new Map(items.map((i) => [i.key, byName[i.name]]));
  });
  const deps = {
    now,
    readPage: vi.fn(async (url: string) => {
      const page = site[url];
      if (!page) throw new Error(`404 ${url}`);
      return page;
    }),
    complete: vi.fn(async () => modelReply),
    search: vi.fn(async () => []),
    classify,
    loadClasses: async () => ({ map }),
    resolve: vi.fn(async (_s: unknown, items: { name: string }[]) =>
      items.map((i) => (i.name === 'Allulose' ? { cid: 90008, canonicalName: 'D-Allulose', synonyms: ['psicose'] } : null)),
    ) as never,
    suggestNewsroom: vi.fn(async () => 'https://www.bonumose.com/news'),
  };
  return { tables, deps, supabase: fakeSupabase(tables) };
}

describe('runCompanyProfile', () => {
  it('fills the profile and places products by the class tree', async () => {
    const { tables, deps, supabase } = setup();
    const outcome = await runCompanyProfile(supabase, user, 'c1', deps);

    // Homepage + About (Careers skipped).
    expect(deps.readPage.mock.calls.map((c) => c[0])).toEqual(['https://www.bonumose.com/', 'https://www.bonumose.com/about']);
    expect(outcome).toMatchObject({ pagesRead: 2, linkedExisting: 1, added: 1, needReview: 1, ignored: 0, families: ['Enzymes'], searched: false });

    const company = tables.companies[0];
    expect(company).toMatchObject({
      name: 'Bonumose',
      name_normalized: 'bonumose',
      description: 'Makes rare sugars from starch with enzymes.',
      headquarters: 'Charlottesville, USA',
      profile_status: 'complete',
      profiled_at: '2026-12-11T12:00:00.000Z',
      suggested_newsroom_url: 'https://www.bonumose.com/news',
    });
    expect(company.profile_notes).toContain('1 already in Mendel, 1 added, 1 for review on Maintenance');
    expect(company.profile_notes).toContain('Skipped 1 family of products (Enzymes).');

    // Allulose matched the existing product by CID: linked as developer, not classified.
    // Tagatose added (0.92) with its class; Kojibiose (proposed class) to review; Enzymes skipped as a family.
    const tagatose = tables.product_ideas.find((p) => p.name === 'Tagatose');
    expect(tagatose).toBeDefined();
    expect(tables.product_companies.map((l) => [l.product_idea_id, l.role, l.found_by])).toEqual([
      ['p-allu', 'developer', 'company_profile'],
      [tagatose!.id, 'supplier', 'company_profile'],
    ]);
    expect(tables.product_idea_classes).toEqual([
      expect.objectContaining({ product_idea_id: tagatose!.id, class_id: 'rare_sugars_polyols', assigned_by: 'model' }),
    ]);
    expect(tables.product_aliases.map((a) => a.alias_normalized)).toContain('tagatesse');
    expect(tables.company_product_reviews).toEqual([
      expect.objectContaining({ product_name: 'Kojibiose', class_id: 'rare_sugars_polyols', evidence_url: 'https://www.bonumose.com/' }),
    ]);
    expect(deps.classify.mock.calls[0][0].map((i: { name: string }) => i.name)).toEqual(['Tagatose', 'Kojibiose']);
  });

  it('never replaces fields edited by hand, or a name that was typed', async () => {
    const { tables, deps, supabase } = setup({
      name: 'Bonumose Inc',
      name_normalized: 'bonumose',
      headquarters: 'Charlottesville, VA',
      profile_evidence: { headquarters: { manual: true } },
    });
    await runCompanyProfile(supabase, user, 'c1', deps);
    expect(tables.companies[0]).toMatchObject({
      name: 'Bonumose Inc',
      headquarters: 'Charlottesville, VA',
      description: 'Makes rare sugars from starch with enzymes.',
      profile_evidence: expect.objectContaining({ headquarters: { manual: true } }),
    });
  });

  it('searches the web when the site names no products', async () => {
    const { deps, supabase } = setup();
    deps.complete
      .mockResolvedValueOnce(JSON.stringify({ name: { value: 'Bonumose' }, products: [] }))
      .mockResolvedValueOnce(
        JSON.stringify({ products: [{ name: 'Tagatose', role: 'sells', quote: 'Bonumose began selling tagatose to beverage makers this year.', page: 1 }] }),
      );
    deps.search.mockResolvedValueOnce([
      {
        url: 'https://foodnavigator.example/bonumose',
        title: 'Bonumose scales up',
        content: `Bonumose began selling tagatose to beverage makers this year. ${'More text. '.repeat(60)}`,
      },
    ] as never);
    const outcome = await runCompanyProfile(supabase, user, 'c1', deps);
    // The name the pages use (not the title guess "Home") goes into the search.
    expect(deps.search).toHaveBeenCalledWith('Bonumose products ingredients');
    expect(outcome).toMatchObject({ searched: true, added: 1, pagesRead: 3 });
  });

  it('skips families and searches for products led by their names', async () => {
    const { tables, deps, supabase } = setup();
    deps.complete
      .mockResolvedValueOnce(
        JSON.stringify({
          name: { value: 'Bonumose' },
          products: [
            { name: 'Rare sugars', level: 'family', role: 'sells', quote: 'Bonumose makes rare sugars from starch using enzymes.', page: 1 },
            { name: 'Enzymes', level: 'product', role: 'sells', quote: 'Our enzymes are made in-house.', page: 1 },
          ],
        }),
      )
      .mockResolvedValueOnce(JSON.stringify({ products: [] }));
    deps.search.mockResolvedValueOnce([
      { url: 'https://www.bonumose.com/products', title: 'Products', content: `Bonumose rare sugar products. ${'More text. '.repeat(60)}` },
    ] as never);
    const outcome = await runCompanyProfile(supabase, user, 'c1', deps);
    expect(deps.search).toHaveBeenCalledWith('Bonumose Rare sugars Enzymes products');
    expect(outcome).toMatchObject({ searched: true, added: 0, needReview: 0, families: ['Rare sugars', 'Enzymes'] });
    expect(tables.company_product_reviews).toEqual([]);
    expect(tables.companies[0].profile_notes).toContain('Skipped 2 families of products (Rare sugars, Enzymes).');
  });

  it('sends a name that may be a family to review even when the tree is sure, and skips what the tree calls a family', async () => {
    const { tables, deps, supabase } = setup();
    deps.complete.mockResolvedValueOnce(
      JSON.stringify({
        name: { value: 'Bonumose' },
        products: [
          { name: 'Tagatose', role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse.', page: 1 },
          { name: 'Kojibiose', role: 'sells', quote: 'We also make kojibiose for research.', page: 1 },
          { name: 'Starch sugars', role: 'sells', quote: 'Starch sugars are made at pilot scale.', page: 1 },
        ],
      }),
    );
    deps.classify.mockImplementationOnce(async (items: { key: string; name: string }[]) => {
      const byName: Record<string, ClassResult> = {
        Tagatose: cls('rare_sugars_polyols', 0.92),
        Kojibiose: { ...cls('rare_sugars_polyols', 0.9), isFamily: true },
        'Starch sugars': cls('rare_sugars_polyols', 0.9),
      };
      return new Map(items.map((i) => [i.key, byName[i.name]]));
    });
    const outcome = await runCompanyProfile(supabase, user, 'c1', deps);
    expect(outcome).toMatchObject({ added: 1, needReview: 1, families: ['Kojibiose'] });
    expect(tables.company_product_reviews).toEqual([
      expect.objectContaining({ product_name: 'Starch sugars', reason: 'possible_category' }),
    ]);
    expect(tables.product_ideas.map((p) => p.name)).toContain('Tagatose');
    expect(tables.product_ideas.map((p) => p.name)).not.toContain('Kojibiose');
  });

  it('records a failure instead of throwing', async () => {
    const { tables, deps, supabase } = setup({ website: 'https://down.example/' });
    expect(await runCompanyProfile(supabase, user, 'c1', deps)).toBeNull();
    expect(tables.companies[0]).toMatchObject({ profile_status: 'failed', profile_error: '404 https://down.example/' });
  });

  it('skips the newsroom suggestion when a newsroom is followed', async () => {
    const { tables, deps, supabase } = setup();
    tables.feed_queries.push({ id: 'q1', company_id: 'c1' });
    await runCompanyProfile(supabase, user, 'c1', deps);
    expect(deps.suggestNewsroom).not.toHaveBeenCalled();
  });
});

describe('profileNotes', () => {
  it('says when nothing was found', () => {
    expect(
      profileNotes({ pagesRead: 1, searched: true, linkedExisting: 0, added: 0, needReview: 0, ignored: 0, families: [], fields: [], errors: [] }),
    ).toBe('Read 1 page (plus a web search). No products found.');
  });

  it('names the families it skipped', () => {
    const notes = profileNotes({
      pagesRead: 3,
      searched: true,
      linkedExisting: 0,
      added: 0,
      needReview: 0,
      ignored: 0,
      families: ['probiotics', 'synbiotics'],
      fields: [],
      errors: [],
    });
    expect(notes).toContain('No specific products found.');
    expect(notes).toContain('Skipped 2 families of products (probiotics, synbiotics).');
  });
});

describe('resolveCompanyProductReview', () => {
  const review = {
    id: 'r1',
    user_id: user,
    company_id: 'c1',
    product_name: 'Kojibiose',
    product_name_normalized: 'kojibiose',
    aliases: [],
    brands: ['Kojiwise'],
    role: 'supplier',
    evidence_url: 'https://www.bonumose.com/',
    quote: 'We also make kojibiose for research.',
  };
  const deps = { now, loadClasses: async () => ({ map }), resolve: vi.fn(async () => [null]) as never };

  it('approves into a class: adds the product, links the company, clears the review', async () => {
    const tables: Record<string, Row[]> = { company_product_reviews: [{ ...review }], product_ideas: [], product_aliases: [] };
    const supabase = fakeSupabase(tables);
    const result = await resolveCompanyProductReview(supabase, user, 'r1', { action: 'use', classId: 'rare_sugars_polyols' }, deps);
    expect(result.className).toBe(map.byId.get('rare_sugars_polyols')!.name);
    expect(tables.product_ideas.map((p) => p.name)).toEqual(['Kojibiose']);
    expect(tables.product_companies).toEqual([
      expect.objectContaining({ product_idea_id: result.productId, company_id: 'c1', role: 'supplier', found_by: 'company_profile' }),
    ]);
    expect(tables.product_idea_classes).toEqual([expect.objectContaining({ class_id: 'rare_sugars_polyols', confidence: 1 })]);
    expect(tables.product_aliases.find((a) => a.alias_normalized === 'kojiwise')).toMatchObject({ kind: 'brand' });
    expect(tables.company_product_reviews).toEqual([]);
  });

  it('adds a new class under a parent, then approves', async () => {
    const tables: Record<string, Row[]> = { company_product_reviews: [{ ...review }], product_class_additions: [] };
    const supabase = fakeSupabase(tables);
    const loadClasses = async () => ({
      map: buildClassMap(
        tables.product_class_additions.map((a) => ({
          classId: a.class_id as string,
          parentId: a.parent_id as string,
          name: a.name as string,
          examples: a.examples as string[],
          note: null,
          createdAt: null,
        })),
      ),
    });
    const result = await resolveCompanyProductReview(
      supabase,
      user,
      'r1',
      { action: 'add', newClass: { name: 'Research sugars', parentId: 'life_science_tools' } },
      { ...deps, loadClasses },
    );
    expect(result.className).toBe('Research sugars');
    expect(tables.product_class_additions).toEqual([expect.objectContaining({ name: 'Research sugars', parent_id: 'life_science_tools' })]);
  });

  it('deletes on dismiss, and 404s an unknown review', async () => {
    const tables: Record<string, Row[]> = { company_product_reviews: [{ ...review }] };
    const supabase = fakeSupabase(tables);
    await resolveCompanyProductReview(supabase, user, 'r1', { action: 'dismiss' }, deps);
    expect(tables.company_product_reviews).toEqual([]);
    await expect(resolveCompanyProductReview(supabase, user, 'r1', { action: 'dismiss' }, deps)).rejects.toMatchObject({ status: 404 });
  });
});
