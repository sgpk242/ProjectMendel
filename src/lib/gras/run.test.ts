import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import type { Database } from '@/lib/types/database';

import { buildClassMap } from '@/lib/product-classes/tree';

import type { GrasDetail, GrasListRow } from './fda';
import { resolveNoticeReview } from './review';
import { grasCheckMessage, runGrasCheck } from './run';

type Row = Record<string, unknown>;

/** A tiny in-memory stand-in for the supabase-js query builder (eq / in / gte / is / neq filters only). */
function fakeSupabase(tables: Record<string, Row[]>) {
  let nextId = 1;
  const filtersMatch = (row: Row, filters: ((r: Row) => boolean)[]) => filters.every((f) => f(row));

  function query(table: string) {
    const rows = (tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: { kind: 'select' } | { kind: 'update'; values: Row } = { kind: 'select' };
    const builder = {
      select: () => builder,
      eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), builder),
      in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), builder),
      gte: (col: string, v: number) => (filters.push((r) => typeof r[col] === 'number' && (r[col] as number) >= v), builder),
      is: (col: string, v: null) => (filters.push((r) => (r[col] ?? null) === v), builder),
      neq: (col: string, v: unknown) => (filters.push((r) => r[col] !== v), builder),
      order: () => builder,
      range: () => builder,
      update: (values: Row) => ((op = { kind: 'update', values }), builder),
      upsert: (values: Row | Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }) => {
        const keys = opts.onConflict.split(',');
        for (const v of [values].flat()) {
          if (!rows.some((r) => keys.every((k) => r[k] === v[k]))) rows.push({ id: `${table}-${nextId++}`, ...v });
        }
        return Promise.resolve({ data: null, error: null });
      },
      insert: (values: Row) => {
        const row = { id: `${table}-${nextId++}`, ...values };
        rows.push(row);
        return { select: () => ({ single: () => Promise.resolve({ data: row, error: null }) }) };
      },
      then: (resolve: (v: { data: Row[] | null; error: null }) => unknown) => {
        const hit = rows.filter((r) => filtersMatch(r, filters));
        if (op.kind === 'update') {
          for (const r of hit) Object.assign(r, op.values);
          return Promise.resolve(resolve({ data: null, error: null }));
        }
        return Promise.resolve(resolve({ data: hit, error: null }));
      },
    };
    return builder;
  }
  return { from: query } as unknown as SupabaseClient<Database>;
}

const listRow = (grn: number, substance: string, fdaLetter = 'Pending'): GrasListRow => ({
  grn,
  substance,
  closureDate: fdaLetter === 'Pending' ? null : '2026-12-01',
  fdaLetter,
  letterUrl: fdaLetter === 'Pending' ? null : `https://www.fda.gov/media/${grn}/download`,
});
const detail = (substance: string, notifier: string): GrasDetail => ({
  substance,
  intendedUse: 'Intended for use in foods.',
  basis: 'Scientific procedures',
  notifier,
  notifierAddress: 'Somewhere',
  noticePdfUrl: null,
  closureDate: null,
  fdaLetter: 'Pending',
  letterUrl: null,
});

describe('runGrasCheck', () => {
  const now = () => new Date('2026-12-11T12:00:00Z');
  const user = 'u1';
  const map = buildClassMap();
  const result = (classId: string | null, confidence: number, shortName: string, moleculeClass: string | null = null, proposed = false) => ({
    classIds: classId ? [classId] : [],
    confidence,
    shortName,
    moleculeClass: moleculeClass as never,
    proposedClass: proposed ? { name: 'Mycelium ingredients', parentId: 'animal_free_proteins', reason: 'No fungal-biomass class' } : null,
  });

  function setup() {
    const tables: Record<string, Row[]> = {
      gras_notices: [
        {
          id: 'g-old',
          user_id: user,
          grn: 1300,
          substance: 'Zeaxanthin',
          intended_use: null,
          notifier: 'Old Co',
          fda_letter: 'Pending',
          closure_date: null,
          letter_url: null,
          match: 'none',
          company_id: null,
          product_idea_id: null,
          class_id: 'food_colorants',
          review_status: 'none',
        },
      ],
      companies: [{ id: 'c-novo', user_id: user, name: 'Novozymes', name_normalized: 'novozymes' }],
      product_ideas: [
        { id: 'p-2fl', user_id: user, name: "2'-fucosyllactose", pubchem_cid: 123, molecule_class: 'oligosaccharide', interest_rating: 4 },
      ],
      product_aliases: [],
      product_companies: [],
      product_idea_classes: [],
    };
    const details: Record<number, GrasDetail> = {
      1375: detail('3-fucosyllactose', 'Cataya Bio (Shanghai) Co., Ltd.'),
      1345: detail('Asparaginase enzyme preparation', 'Novozymes North America Inc.'),
      1330: detail('Mycelium biomass', 'MycoTechnology, Inc.'),
      1320: detail('Rebaudioside M', 'SweetCo LLC'),
    };
    const deps = {
      now,
      fetchList: async () => [
        listRow(1375, '3-fucosyllactose'),
        listRow(1345, 'Asparaginase'),
        listRow(1330, 'Mycelium'),
        listRow(1320, 'Reb M'),
        listRow(1300, 'Zeaxanthin', 'FDA has no questions'),
      ],
      fetchDetail: vi.fn(async (grn: number) => details[grn]),
      loadClasses: vi.fn(async () => ({ map, watched: new Set(['infant_medical_nutrition']) })),
      classify: vi.fn(async () =>
        new Map([
          ['1375', result('hmos', 0.95, '3-fucosyllactose', 'oligosaccharide')],
          ['1345', result('food_processing_enzymes', 0.9, 'asparaginase', 'enzyme')],
          ['1330', result('biomass_proteins', 0.5, 'mycelium biomass', 'biomass', true)],
          ['1320', result('steviol_mogrosides', 0.92, 'Rebaudioside M', 'small_molecule')],
        ]),
      ),
      resolve: async (_s: unknown, compounds: { name: string }[]) => compounds.map(() => null),
    };
    return { tables, deps, supabase: fakeSupabase(tables) };
  }

  it('records known companies, adds watched classes, queues uncertain notices, lists the rest, and updates letters', async () => {
    const { tables, deps, supabase } = setup();
    const outcome = await runGrasCheck(supabase, user, deps);

    expect(outcome).toMatchObject({
      checked: 5,
      added: 4,
      updated: 1,
      reclassified: 0,
      linkedCompany: 1,
      addedFamily: 1,
      needReview: 1,
      notTracked: 1,
      families: ['Human Milk Oligosaccharides'],
      errors: [],
    });
    // Only new notices are read in detail.
    expect(deps.fetchDetail).toHaveBeenCalledTimes(4);

    // The seen notice took FDA's new letter from the list.
    expect(tables.gras_notices.find((r) => r.grn === 1300)).toMatchObject({
      fda_letter: 'FDA has no questions',
      closure_date: '2026-12-01',
      letter_url: 'https://www.fda.gov/media/1300/download',
    });

    // Known notifier (a regional subsidiary of a known company): linked as developer of a new product, which gets the class.
    const novo = tables.gras_notices.find((r) => r.grn === 1345)!;
    expect(novo).toMatchObject({ match: 'company', company_id: 'c-novo', class_id: 'food_processing_enzymes', class_confidence: 0.9 });
    const asparaginase = tables.product_ideas.find((p) => p.name === 'asparaginase')!;
    expect(asparaginase.molecule_class).toBe('enzyme');
    expect(asparaginase.interest_rating).toBeUndefined(); // unrated, for triage on /products
    expect(asparaginase.classified_at).toBe('2026-12-11T12:00:00.000Z');
    expect(novo.product_idea_id).toBe(asparaginase.id);
    expect(tables.product_idea_classes).toContainEqual(
      expect.objectContaining({ product_idea_id: asparaginase.id, class_id: 'food_processing_enzymes', assigned_by: 'model' }),
    );

    // Unknown notifier in a watched branch (HMOs sit under Infant & Medical Nutrition): company and product created.
    const cataya = tables.gras_notices.find((r) => r.grn === 1375)!;
    expect(cataya).toMatchObject({ match: 'family', family: 'Human Milk Oligosaccharides', class_id: 'hmos', review_status: 'none' });
    const company = tables.companies.find((c) => c.id === cataya.company_id)!;
    expect(company.name).toBe('Cataya Bio (Shanghai) Co., Ltd.');
    expect(tables.product_ideas.find((p) => p.id === cataya.product_idea_id)?.name).toBe('3-fucosyllactose');

    // Uncertain, with a proposed class: waits for review, nothing created.
    const myco = tables.gras_notices.find((r) => r.grn === 1330)!;
    expect(myco).toMatchObject({ match: 'none', review_status: 'pending', company_id: null, product_idea_id: null, short_name: 'mycelium biomass' });
    expect(myco.proposed_class).toEqual({ name: 'Mycelium ingredients', parentId: 'animal_free_proteins', reason: 'No fungal-biomass class' });
    expect(tables.companies.some((c) => String(c.name).startsWith('MycoTechnology'))).toBe(false);

    // Confident but not watched: listed only.
    expect(tables.gras_notices.find((r) => r.grn === 1320)).toMatchObject({ match: 'none', review_status: 'none', class_id: 'steviol_mogrosides' });
    expect(tables.companies.some((c) => String(c.name).startsWith('SweetCo'))).toBe(false);

    // Developer links carry the FDA notice as evidence.
    expect(tables.product_companies).toHaveLength(2);
    expect(tables.product_companies.every((l) => l.role === 'developer' && l.found_by === 'gras')).toBe(true);
    expect(tables.product_companies.find((l) => l.company_id === 'c-novo')).toMatchObject({
      evidence_url: 'https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?set=GRASNotices&id=1345',
      detail: 'GRAS notice GRN 1345 (pending): intended for use in foods.',
    });
  });

  it('a second check finds nothing new and classifies nothing again', async () => {
    const { deps, supabase } = setup();
    await runGrasCheck(supabase, user, deps);
    deps.classify.mockClear();
    const again = await runGrasCheck(supabase, user, deps);
    expect(again).toMatchObject({ added: 0, updated: 0, reclassified: 0 });
    expect(deps.classify).not.toHaveBeenCalled();
    expect(grasCheckMessage(again)).toBe('No new notices (5 checked)');
  });

  it('classifies an earlier notice that has no class, and adds it when its class is watched', async () => {
    const { tables, deps, supabase } = setup();
    tables.gras_notices.push({
      id: 'g-1200',
      user_id: user,
      grn: 1200,
      substance: "6'-sialyllactose sodium salt",
      intended_use: 'Infant formula',
      notifier: 'Glycom A/S',
      fda_letter: 'FDA has no questions',
      match: 'none',
      company_id: null,
      product_idea_id: null,
      class_id: null,
      review_status: 'none',
    });
    deps.classify.mockImplementation(async () => new Map([['1200', result('hmos', 0.9, "6'-SL", 'oligosaccharide')]]));
    deps.fetchList = async () => [listRow(1300, 'Zeaxanthin')];
    const outcome = await runGrasCheck(supabase, user, deps);
    expect(outcome).toMatchObject({ added: 0, reclassified: 1, addedFamily: 1 });
    const row = tables.gras_notices.find((r) => r.grn === 1200)!;
    expect(row).toMatchObject({ match: 'family', class_id: 'hmos', family: 'Human Milk Oligosaccharides' });
    expect(tables.companies.find((c) => c.id === row.company_id)?.name).toBe('Glycom A/S');
    expect(grasCheckMessage(outcome)).toBe('No new notices (1 checked), 1 earlier notice classified: 1 added (Human Milk Oligosaccharides)');
  });

  it('links a notice to an existing product by alias instead of creating one', async () => {
    const { tables, deps, supabase } = setup();
    tables.product_aliases.push({ user_id: user, product_idea_id: 'p-2fl', alias_normalized: '3-fucosyllactose' });
    await runGrasCheck(supabase, user, deps);
    expect(tables.gras_notices.find((r) => r.grn === 1375)?.product_idea_id).toBe('p-2fl');
  });

  it('leaves a notice whose page failed for the next check', async () => {
    const { tables, deps, supabase } = setup();
    deps.fetchDetail.mockImplementation(async (grn: number) => {
      if (grn === 1330) throw new Error('timeout');
      return detail('x', 'Novozymes A/S');
    });
    const outcome = await runGrasCheck(supabase, user, deps);
    expect(outcome.errors).toEqual(['GRN 1330: timeout']);
    expect(tables.gras_notices.some((r) => r.grn === 1330)).toBe(false);
  });

  it('still records known companies when the class call fails, and leaves the rest unclassified for next time', async () => {
    const { tables, deps, supabase } = setup();
    deps.classify.mockRejectedValue(new Error('Groq 429'));
    const outcome = await runGrasCheck(supabase, user, deps);
    expect(outcome).toMatchObject({ linkedCompany: 1, addedFamily: 0, needReview: 0, notTracked: 3 });
    expect(outcome.errors).toEqual(['Product classes: Groq 429']);
    expect(tables.gras_notices.find((r) => r.grn === 1375)).toMatchObject({ class_id: null, review_status: 'none' });
  });
});

describe('grasCheckMessage', () => {
  it('summarises a check', () => {
    expect(
      grasCheckMessage({
        checked: 50,
        added: 4,
        updated: 1,
        reclassified: 0,
        linkedCompany: 1,
        addedFamily: 1,
        needReview: 1,
        notTracked: 1,
        families: ['HMOs'],
        errors: [],
      }),
    ).toBe('4 new: 1 from a company you track, 1 added (HMOs), 1 needs review on Maintenance, 1 outside your watched classes; 1 with a new FDA letter');
  });
});

describe('resolveNoticeReview', () => {
  const user = 'u1';
  const now = () => new Date('2026-12-11T12:00:00Z');

  function setup(watched: string[] = []) {
    const tables: Record<string, Row[]> = {
      gras_notices: [
        {
          id: 'g-1330',
          user_id: user,
          grn: 1330,
          substance: 'Mycelium biomass from Fusarium venenatum',
          short_name: 'mycelium biomass',
          intended_use: 'Meat analogues',
          notifier: 'MycoTechnology, Inc.',
          fda_letter: 'Pending',
          match: 'none',
          class_id: 'biomass_proteins',
          review_status: 'pending',
        },
      ],
      companies: [],
      product_ideas: [],
      product_aliases: [],
      product_companies: [],
      product_idea_classes: [],
      product_class_additions: [],
    };
    const supabase = fakeSupabase(tables);
    const loadClasses = vi.fn(async () => ({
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
      watched: new Set(watched),
    }));
    const deps = { now, loadClasses, resolve: async (_s: unknown, c: { name: string }[]) => c.map(() => null) };
    return { tables, supabase, deps };
  }

  it('use: an unwatched class resolves the notice without adding anything', async () => {
    const { tables, supabase, deps } = setup();
    const r = await resolveNoticeReview(supabase, user, 1330, { action: 'use', classId: 'biomass_proteins' }, deps);
    expect(r).toMatchObject({ match: 'none', classId: 'biomass_proteins', className: 'Biomass & Single-Cell Protein' });
    expect(tables.gras_notices[0]).toMatchObject({ review_status: 'resolved', class_id: 'biomass_proteins', class_confidence: 1, match: 'none' });
    expect(tables.companies).toHaveLength(0);
  });

  it('use: a watched class adds the company and product, named by the short name', async () => {
    const { tables, supabase, deps } = setup(['food_beverage_nutrition']);
    const r = await resolveNoticeReview(supabase, user, 1330, { action: 'use', classId: 'biomass_proteins' }, deps);
    expect(r.match).toBe('family');
    expect(tables.companies[0].name).toBe('MycoTechnology, Inc.');
    expect(tables.product_ideas[0].name).toBe('mycelium biomass');
    expect(tables.gras_notices[0]).toMatchObject({ match: 'family', product_idea_id: tables.product_ideas[0].id, company_id: tables.companies[0].id });
    expect(tables.product_idea_classes[0]).toMatchObject({ class_id: 'biomass_proteins', confidence: 1 });
  });

  it('add: creates the class under its parent and places the notice in it', async () => {
    const { tables, supabase, deps } = setup(['animal_free_proteins']);
    const r = await resolveNoticeReview(
      supabase,
      user,
      1330,
      { action: 'add', newClass: { name: 'Mycelium Ingredients', parentId: 'animal_free_proteins' } },
      deps,
    );
    expect(tables.product_class_additions[0]).toMatchObject({
      class_id: 'mycelium_ingredients',
      parent_id: 'animal_free_proteins',
      name: 'Mycelium Ingredients',
      examples: ['mycelium biomass'],
    });
    expect(r).toMatchObject({ match: 'family', classId: 'mycelium_ingredients' });
  });

  it('add: refuses a name already in the map, and an unknown parent', async () => {
    const { supabase, deps } = setup();
    await expect(
      resolveNoticeReview(supabase, user, 1330, { action: 'add', newClass: { name: 'sweet proteins', parentId: 'sweeteners' } }, deps),
    ).rejects.toThrow(/already in the map/);
    await expect(
      resolveNoticeReview(supabase, user, 1330, { action: 'add', newClass: { name: 'New', parentId: 'nope' } }, deps),
    ).rejects.toThrow(/Unknown parent/);
  });

  it('dismiss: marks the notice dismissed', async () => {
    const { tables, supabase, deps } = setup();
    await resolveNoticeReview(supabase, user, 1330, { action: 'dismiss' }, deps);
    expect(tables.gras_notices[0].review_status).toBe('dismissed');
  });

  it('a notice that is not the user\'s is not found', async () => {
    const { supabase, deps } = setup();
    await expect(resolveNoticeReview(supabase, 'u2', 1330, { action: 'dismiss' }, deps)).rejects.toThrow('Notice not found');
  });
});
