import type { CompoundMarket, MoleculeClass } from '@/lib/constants';
import { normalizeName } from '@/lib/pubchem';

/**
 * Filtering, search and sorting for the /products table. Pure, so the
 * client table and tests share it.
 */

export type ProductRow = {
  id: string;
  name: string;
  /** Other names (brands, abbreviations, generic names) for search. */
  aliases: string[];
  /** null = never rated, 0 = de-listed, 1–5 = rated. */
  rating: number | null;
  market: CompoundMarket | null;
  moleculeClass: MoleculeClass | null;
  sourceCount: number;
  supplierCount: number;
  buyerCount: number;
  /** Most recent date a linked source was published (or captured), ISO. */
  lastActivity: string | null;
  marketMinUsdM: number | null;
  marketMaxUsdM: number | null;
  cagrMin: number | null;
  cagrMax: number | null;
  /** True when the market figures are for the parent category. */
  categoryLevel: boolean;
  researchedAt: string | null;
  /** Product class map ids the product is placed in. */
  classIds: string[];
};

/** A class in the /products filter: `ids` is the class and every class under it. */
export type ProductClassOption = { id: string; name: string; depth: number; ids: string[] };

export type StatusFilter = 'active' | 'rated' | 'unrated' | 'delisted';
export type MarketFilter = 'all' | 'industrial' | 'pharma' | 'untagged';

export type ProductFilters = {
  query: string;
  status: StatusFilter;
  market: MarketFilter;
  moleculeClass: MoleculeClass | 'all';
  /** A product class and every class under it (see `descendantIds()`); null = any class. */
  productClassIds?: string[] | null;
};

export const SORT_KEYS = ['name', 'rating', 'sources', 'marketSize', 'cagr', 'companies', 'lastActivity'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

function matchesStatus(row: ProductRow, status: StatusFilter): boolean {
  switch (status) {
    case 'active':
      return row.rating !== 0;
    case 'rated':
      return row.rating !== null && row.rating > 0;
    case 'unrated':
      return row.rating === null;
    case 'delisted':
      return row.rating === 0;
  }
}

/** "Industrial" and "Pharma" include compounds tagged as both. */
function matchesMarket(row: ProductRow, market: MarketFilter): boolean {
  if (market === 'all') return true;
  if (market === 'untagged') return row.market === null;
  return row.market === market || row.market === 'both';
}

/** Every word of the query must appear in the name or one alias. */
function matchesQuery(row: ProductRow, query: string): boolean {
  const words = normalizeName(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const haystacks = [row.name, ...row.aliases].map(normalizeName);
  return haystacks.some((h) => words.every((w) => h.includes(w)));
}

/** In the chosen class or under it. */
function matchesProductClass(row: ProductRow, classIds: string[] | null): boolean {
  return !classIds || row.classIds.some((id) => classIds.includes(id));
}

export function filterProducts(rows: ProductRow[], filters: ProductFilters): ProductRow[] {
  return rows.filter(
    (row) =>
      matchesStatus(row, filters.status) &&
      matchesMarket(row, filters.market) &&
      (filters.moleculeClass === 'all' || row.moleculeClass === filters.moleculeClass) &&
      matchesProductClass(row, filters.productClassIds ?? null) &&
      matchesQuery(row, filters.query),
  );
}

function sortValue(row: ProductRow, key: SortKey): string | number | null {
  switch (key) {
    case 'name':
      return row.name.toLowerCase();
    case 'rating':
      return row.rating !== null && row.rating > 0 ? row.rating : null;
    case 'sources':
      return row.sourceCount;
    case 'marketSize':
      return row.marketMaxUsdM;
    case 'cagr':
      return row.cagrMax;
    case 'companies':
      return row.supplierCount + row.buyerCount;
    case 'lastActivity':
      return row.lastActivity;
  }
}

/**
 * Sort by `key`; empty values (unrated, no market figure, no activity) go
 * last in either direction. Ties fall back to name.
 */
export function sortProducts(rows: ProductRow[], key: SortKey, direction: 'asc' | 'desc'): ProductRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb !== null) return 1;
    if (vb === null && va !== null) return -1;
    if (va !== null && vb !== null && va !== vb) return (va < vb ? -1 : 1) * sign;
    return a.name.localeCompare(b.name);
  });
}
