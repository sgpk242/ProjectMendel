import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import type { Database } from '@/lib/types/database';

import type { GrasDetail, GrasListRow } from './fda';
import { grasCheckMessage, runGrasCheck } from './run';

type Row = Record<string, unknown>;

/** A tiny in-memory stand-in for the supabase-js query builder (eq / in / gte filters only). */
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

  function setup() {
    const tables: Record<string, Row[]> = {
      gras_notices: [
        { id: 'g-old', user_id: user, grn: 1300, fda_letter: 'Pending', closure_date: null, letter_url: null },
      ],
      companies: [{ id: 'c-novo', user_id: user, name: 'Novozymes', name_normalized: 'novozymes' }],
      product_ideas: [
        { id: 'p-2fl', user_id: user, name: "2'-fucosyllactose", pubchem_cid: 123, molecule_class: 'oligosaccharide', interest_rating: 4 },
      ],
      product_aliases: [],
      product_companies: [],
    };
    const details: Record<number, GrasDetail> = {
      1375: detail('3-fucosyllactose', 'Cataya Bio (Shanghai) Co., Ltd.'),
      1345: detail('Asparaginase enzyme preparation', 'Novozymes North America Inc.'),
      1330: detail('Mycelium biomass', 'MycoTechnology, Inc.'),
    };
    const deps = {
      now,
      fetchList: async () => [
        listRow(1375, '3-fucosyllactose'),
        listRow(1345, 'Asparaginase'),
        listRow(1330, 'Mycelium'),
        listRow(1300, 'Zeaxanthin', 'FDA has no questions'),
      ],
      fetchDetail: vi.fn(async (grn: number) => details[grn]),
      classify: vi.fn(async () =>
        new Map([
          [1375, { shortName: '3-fucosyllactose', moleculeClass: 'oligosaccharide' as const, family: 'human milk oligosaccharides', trackedProductIds: ['p-2fl'] }],
          [1345, { shortName: 'asparaginase', moleculeClass: 'enzyme' as const, family: 'food enzymes', trackedProductIds: [] }],
          [1330, { shortName: 'mycelium biomass', moleculeClass: 'biomass' as const, family: 'mycoprotein', trackedProductIds: [] }],
        ]),
      ),
      resolve: async (_s: unknown, compounds: { name: string }[]) => compounds.map(() => null),
    };
    return { tables, deps, supabase: fakeSupabase(tables) };
  }

  it('records known companies, adds tracked families, lists the rest, and updates letters', async () => {
    const { tables, deps, supabase } = setup();
    const outcome = await runGrasCheck(supabase, user, deps);

    expect(outcome).toMatchObject({
      checked: 4,
      added: 3,
      updated: 1,
      linkedCompany: 1,
      addedFamily: 1,
      notTracked: 1,
      families: ['human milk oligosaccharides'],
      errors: [],
    });
    // Only new notices are read in detail.
    expect(deps.fetchDetail).toHaveBeenCalledTimes(3);

    // The seen notice took FDA's new letter from the list.
    expect(tables.gras_notices.find((r) => r.grn === 1300)).toMatchObject({
      fda_letter: 'FDA has no questions',
      closure_date: '2026-12-01',
      letter_url: 'https://www.fda.gov/media/1300/download',
    });

    // Known notifier (a regional subsidiary of a known company): linked as developer of a new product.
    const novo = tables.gras_notices.find((r) => r.grn === 1345)!;
    expect(novo).toMatchObject({ match: 'company', company_id: 'c-novo' });
    const asparaginase = tables.product_ideas.find((p) => p.name === 'asparaginase')!;
    expect(asparaginase.molecule_class).toBe('enzyme');
    expect(asparaginase.interest_rating).toBeUndefined(); // unrated, for triage on /products
    expect(novo.product_idea_id).toBe(asparaginase.id);

    // Unknown notifier in a tracked family: company and product created.
    const cataya = tables.gras_notices.find((r) => r.grn === 1375)!;
    expect(cataya.match).toBe('family');
    const company = tables.companies.find((c) => c.id === cataya.company_id)!;
    expect(company.name).toBe('Cataya Bio (Shanghai) Co., Ltd.');
    expect(tables.product_ideas.find((p) => p.id === cataya.product_idea_id)?.name).toBe('3-fucosyllactose');

    // Not in a tracked family: listed, nothing created.
    expect(tables.gras_notices.find((r) => r.grn === 1330)).toMatchObject({ match: 'none', company_id: null, product_idea_id: null });
    expect(tables.companies.some((c) => String(c.name).startsWith('MycoTechnology'))).toBe(false);

    // Developer links carry the FDA notice as evidence.
    expect(tables.product_companies).toHaveLength(2);
    expect(tables.product_companies.every((l) => l.role === 'developer' && l.found_by === 'gras')).toBe(true);
    expect(tables.product_companies.find((l) => l.company_id === 'c-novo')).toMatchObject({
      evidence_url: 'https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?set=GRASNotices&id=1345',
      detail: 'GRAS notice GRN 1345 (pending): intended for use in foods.',
    });
  });

  it('a second check finds nothing new', async () => {
    const { deps, supabase } = setup();
    await runGrasCheck(supabase, user, deps);
    const again = await runGrasCheck(supabase, user, deps);
    expect(again).toMatchObject({ added: 0, updated: 0 });
    expect(grasCheckMessage(again)).toBe('No new notices (4 checked)');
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

  it('still records known companies when the family call fails', async () => {
    const { deps, supabase } = setup();
    deps.classify.mockRejectedValue(new Error('Groq 429'));
    const outcome = await runGrasCheck(supabase, user, deps);
    expect(outcome).toMatchObject({ linkedCompany: 1, addedFamily: 0, notTracked: 2 });
    expect(outcome.errors).toEqual(['Product families: Groq 429']);
  });
});

describe('grasCheckMessage', () => {
  it('summarises a check', () => {
    expect(
      grasCheckMessage({ checked: 50, added: 3, updated: 1, linkedCompany: 1, addedFamily: 1, notTracked: 1, families: ['HMOs'], errors: [] }),
    ).toBe('3 new: 1 from a company you track, 1 added (HMOs), 1 outside your product families; 1 with a new FDA letter');
  });
});
