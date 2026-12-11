import { describe, expect, it } from 'vitest';

import { filterProducts, sortProducts, type ProductFilters, type ProductRow } from './products-table';

const row = (over: Partial<ProductRow>): ProductRow => ({
  id: over.name ?? 'x',
  name: 'x',
  aliases: [],
  rating: null,
  market: null,
  moleculeClass: null,
  sourceCount: 0,
  supplierCount: 0,
  buyerCount: 0,
  lastActivity: null,
  marketMinUsdM: null,
  marketMaxUsdM: null,
  cagrMin: null,
  cagrMax: null,
  categoryLevel: false,
  researchedAt: null,
  classIds: [],
  ...over,
});

const rows = [
  row({ name: 'rebaudioside M', classIds: ['steviol_mogrosides', 'flavors_taste'], aliases: ['Reb M', 'EverSweet'], rating: 5, market: 'industrial', moleculeClass: 'small_molecule', sourceCount: 4, marketMaxUsdM: 845, lastActivity: '2026-11-01' }),
  row({ name: 'monellin', classIds: ['sweet_proteins'], aliases: ['Sweelin'], rating: null, market: 'industrial', moleculeClass: 'protein', sourceCount: 1, lastActivity: '2026-12-01' }),
  row({ name: 'squalene', rating: 0, market: 'both', moleculeClass: 'lipid', sourceCount: 2 }),
  row({ name: 'insulin', rating: 3, market: 'pharma', moleculeClass: 'protein', sourceCount: 7, marketMaxUsdM: 20000 }),
];

const all: ProductFilters = { query: '', status: 'active', market: 'all', moleculeClass: 'all' };
const names = (list: ProductRow[]) => list.map((r) => r.name);

describe('filterProducts', () => {
  it('hides de-listed products from the default view', () => {
    expect(names(filterProducts(rows, all))).toEqual(['rebaudioside M', 'monellin', 'insulin']);
  });

  it('filters by status', () => {
    expect(names(filterProducts(rows, { ...all, status: 'rated' }))).toEqual(['rebaudioside M', 'insulin']);
    expect(names(filterProducts(rows, { ...all, status: 'unrated' }))).toEqual(['monellin']);
    expect(names(filterProducts(rows, { ...all, status: 'delisted' }))).toEqual(['squalene']);
  });

  it('includes "both" under each market and supports untagged', () => {
    const delistedToo = (market: ProductFilters['market']) =>
      names([...filterProducts(rows, { ...all, market }), ...filterProducts(rows, { ...all, market, status: 'delisted' })]);
    expect(delistedToo('pharma')).toEqual(['insulin', 'squalene']);
    expect(names(filterProducts([row({ name: 'x' })], { ...all, market: 'untagged' }))).toEqual(['x']);
  });

  it('searches names and aliases, every word must match', () => {
    expect(names(filterProducts(rows, { ...all, query: 'sweelin' }))).toEqual(['monellin']);
    expect(names(filterProducts(rows, { ...all, query: 'reb m' }))).toEqual(['rebaudioside M']);
    expect(names(filterProducts(rows, { ...all, query: 'reb sweelin' }))).toEqual([]);
  });

  it('filters by molecule category', () => {
    expect(names(filterProducts(rows, { ...all, moleculeClass: 'protein' }))).toEqual(['monellin', 'insulin']);
  });
});

describe('filterProducts by product class', () => {
  it('keeps products in the class or any class under it', () => {
    const sweeteners = ['sweeteners', 'steviol_mogrosides', 'sweet_proteins', 'rare_sugars_polyols'];
    expect(names(filterProducts(rows, { ...all, productClassIds: sweeteners }))).toEqual(['rebaudioside M', 'monellin']);
    expect(names(filterProducts(rows, { ...all, productClassIds: ['sweet_proteins'] }))).toEqual(['monellin']);
    expect(names(filterProducts(rows, { ...all, productClassIds: null }))).toHaveLength(3);
  });
});

describe('sortProducts', () => {
  it('sorts by market size with unknown sizes last in both directions', () => {
    expect(names(sortProducts(rows, 'marketSize', 'desc'))).toEqual(['insulin', 'rebaudioside M', 'monellin', 'squalene']);
    expect(names(sortProducts(rows, 'marketSize', 'asc'))).toEqual(['rebaudioside M', 'insulin', 'monellin', 'squalene']);
  });

  it('treats de-listed and unrated as no rating', () => {
    expect(names(sortProducts(rows, 'rating', 'desc'))).toEqual(['rebaudioside M', 'insulin', 'monellin', 'squalene']);
  });

  it('sorts by last activity and by name', () => {
    expect(names(sortProducts(rows, 'lastActivity', 'desc')).slice(0, 2)).toEqual(['monellin', 'rebaudioside M']);
    expect(names(sortProducts(rows, 'name', 'asc'))).toEqual(['insulin', 'monellin', 'rebaudioside M', 'squalene']);
  });
});
