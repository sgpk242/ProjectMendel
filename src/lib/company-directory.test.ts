import { describe, expect, it } from 'vitest';

import { buildDirectory, filterDirectory } from './company-directory';

const companies = [
  { id: 'c1', name: 'Cargill', website: null },
  { id: 'c2', name: 'The Coca-Cola Company', website: null },
  { id: 'c3', name: 'Amai Proteins', website: 'https://amaiproteins.com' },
];
const names = new Map([
  ['p1', 'rebaudioside M'],
  ['p2', 'monellin'],
]);
const links = [
  { company_id: 'c1', product_idea_id: 'p1', role: 'supplier' as const, detail: 'EverSweet', source_id: 's1' },
  { company_id: 'c2', product_idea_id: 'p1', role: 'buyer' as const, detail: null, source_id: null },
  { company_id: 'c3', product_idea_id: 'p2', role: 'supplier' as const, detail: null, source_id: 's2' },
  { company_id: 'c3', product_idea_id: 'p1', role: 'developer' as const, detail: null, source_id: null },
  // A link to a product that no longer exists is ignored.
  { company_id: 'c1', product_idea_id: 'gone', role: 'supplier' as const, detail: null, source_id: null },
];

describe('buildDirectory', () => {
  it('groups products under each company, sorted by name', () => {
    const dir = buildDirectory(companies, links, names);
    const amai = dir.find((c) => c.id === 'c3')!;
    expect(amai.products.map((p) => [p.name, p.role])).toEqual([
      ['monellin', 'supplier'],
      ['rebaudioside M', 'developer'],
    ]);
    expect(dir.find((c) => c.id === 'c1')!.products).toHaveLength(1);
    expect(dir.find((c) => c.id === 'c1')!.sourceLinks).toBe(1);
  });
});

describe('filterDirectory', () => {
  const dir = buildDirectory(companies, links, names);

  it('sorts alphabetically, ignoring case and product counts', () => {
    expect(filterDirectory(dir, { query: '', role: 'all' }).map((c) => c.name)).toEqual([
      'Amai Proteins',
      'Cargill',
      'The Coca-Cola Company',
    ]);
    const mixed = [
      { ...dir[0], name: 'zymtronix', products: dir[0].products },
      { ...dir[0], name: 'Bonumose', products: [] },
      { ...dir[0], name: 'Ajinomoto', products: [] },
    ];
    expect(filterDirectory(mixed, { query: '', role: 'all' }).map((c) => c.name)).toEqual([
      'Ajinomoto',
      'Bonumose',
      'zymtronix',
    ]);
  });

  it('filters by role and searches company or product names', () => {
    expect(filterDirectory(dir, { query: '', role: 'buyer' }).map((c) => c.name)).toEqual(['The Coca-Cola Company']);
    expect(filterDirectory(dir, { query: 'monellin', role: 'all' }).map((c) => c.name)).toEqual(['Amai Proteins']);
    expect(filterDirectory(dir, { query: 'cargill reb', role: 'all' }).map((c) => c.name)).toEqual(['Cargill']);
  });
});

describe('followed newsrooms', () => {
  const newsroom = { queryId: 'q1', url: 'https://cargill.com/news', feedUrl: null, lastRunAt: null };
  const dir = buildDirectory(companies, links, names, new Map([['c1', newsroom]]));

  it('attaches each company its followed newsroom, or null', () => {
    expect(dir.find((c) => c.id === 'c1')!.newsroom).toEqual(newsroom);
    expect(dir.find((c) => c.id === 'c3')!.newsroom).toBeNull();
  });
});

describe('following companies', () => {
  const dir = buildDirectory(
    companies.map((c) => ({ ...c, followed_at: c.id === 'c2' ? '2026-12-11T00:00:00Z' : null })),
    links,
    names,
  );

  it('marks followed companies', () => {
    expect(dir.filter((c) => c.followed).map((c) => c.id)).toEqual(['c2']);
  });

  it('shows only followed companies in the Following scope, every company in All', () => {
    expect(filterDirectory(dir, { query: '', role: 'all', scope: 'following' }).map((c) => c.name)).toEqual([
      'The Coca-Cola Company',
    ]);
    expect(filterDirectory(dir, { query: '', role: 'all', scope: 'all' })).toHaveLength(3);
  });

  it('a newsroom alone does not make a company followed', () => {
    const withNewsroom = buildDirectory(
      companies,
      links,
      names,
      new Map([['c1', { queryId: 'q', url: 'https://x.test/news', feedUrl: null, lastRunAt: null }]]),
    );
    expect(filterDirectory(withNewsroom, { query: '', role: 'all', scope: 'following' })).toEqual([]);
  });
});
