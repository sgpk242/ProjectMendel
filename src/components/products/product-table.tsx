'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import { RelistButton } from '@/components/product/delist-button';
import { InterestRating } from '@/components/product/interest-rating';
import {
  COMPOUND_MARKET_LABELS,
  MOLECULE_CLASSES,
  MOLECULE_CLASS_LABELS,
  type MoleculeClass,
} from '@/lib/constants';
import {
  filterProducts,
  sortProducts,
  type MarketFilter,
  type ProductClassOption,
  type ProductFilters,
  type ProductRow,
  type SortKey,
  type StatusFilter,
} from '@/lib/products-table';
import { formatPctRange, formatUsdRange } from '@/lib/research/market-summary';

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'active', label: 'All (not de-listed)' },
  { value: 'rated', label: 'Rated' },
  { value: 'unrated', label: 'Unrated' },
  { value: 'delisted', label: 'De-listed' },
];

const MARKET_OPTIONS: { value: MarketFilter; label: string }[] = [
  { value: 'all', label: 'All markets' },
  { value: 'industrial', label: 'Industrial' },
  { value: 'pharma', label: 'Pharma' },
  { value: 'untagged', label: 'Untagged' },
];

const COLUMNS: { key: SortKey; label: string; title?: string }[] = [
  { key: 'name', label: 'Product' },
  { key: 'rating', label: 'Interest' },
  { key: 'marketSize', label: 'Market size', title: 'Range across recent estimates (US$)' },
  { key: 'cagr', label: 'CAGR' },
  { key: 'companies', label: 'Suppliers / buyers' },
  { key: 'sources', label: 'Sources' },
  { key: 'lastActivity', label: 'Last activity', title: 'Most recent source mentioning it' },
];

function formatDate(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** Searchable, filterable, sortable table of every product, with inline rating. */
export function ProductTable({
  rows,
  classOptions = [],
  initialClass = null,
}: {
  rows: ProductRow[];
  classOptions?: ProductClassOption[];
  /** A product class to filter by first (`/products?class=<id>`). */
  initialClass?: string | null;
}) {
  const [filters, setFilters] = useState<ProductFilters>({
    query: '',
    status: 'active',
    market: 'all',
    moleculeClass: 'all',
  });
  const [productClass, setProductClass] = useState<string>(initialClass ?? 'all');
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({
    key: 'rating',
    direction: 'desc',
  });

  const visible = useMemo(() => {
    const productClassIds = classOptions.find((c) => c.id === productClass)?.ids ?? null;
    return sortProducts(filterProducts(rows, { ...filters, productClassIds }), sort.key, sort.direction);
  }, [rows, filters, sort, productClass, classOptions]);

  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: key === 'name' ? 'asc' : 'desc' },
    );
  }

  const set = <K extends keyof ProductFilters>(key: K, value: ProductFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const selectClass = 'rounded border border-border bg-background px-2 py-1.5 text-sm';

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={filters.query}
          onChange={(e) => set('query', e.target.value)}
          placeholder="Search names, brands, abbreviations…"
          className="w-full rounded border border-border bg-background px-3 py-1.5 text-sm sm:w-72"
        />
        <select value={filters.status} onChange={(e) => set('status', e.target.value as StatusFilter)} className={selectClass}>
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select value={filters.market} onChange={(e) => set('market', e.target.value as MarketFilter)} className={selectClass}>
          {MARKET_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          value={filters.moleculeClass}
          onChange={(e) => set('moleculeClass', e.target.value as MoleculeClass | 'all')}
          className={selectClass}
        >
          <option value="all">All categories</option>
          {MOLECULE_CLASSES.map((c) => (
            <option key={c} value={c}>
              {MOLECULE_CLASS_LABELS[c]}
            </option>
          ))}
        </select>
        {classOptions.length > 0 ? (
          <select
            value={productClass}
            onChange={(e) => setProductClass(e.target.value)}
            className={`${selectClass} max-w-64`}
            title="Product class (end use), including the classes under it"
          >
            <option value="all">All product classes</option>
            {classOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {'\u00a0\u00a0'.repeat(c.depth - 1)}
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
        <span className="text-sm text-muted">
          {visible.length} of {rows.length}
        </span>
      </div>

      {visible.length === 0 ? (
        <p className="py-12 text-center text-muted">
          {rows.length === 0 ? 'No products yet. Ingest sources to discover compounds.' : 'No products match these filters.'}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs text-muted">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="whitespace-nowrap px-3 py-2 font-normal" title={c.title}>
                    <button type="button" onClick={() => toggleSort(c.key)} className="hover:text-foreground">
                      {c.label}
                      {sort.key === c.key ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="border-t border-border/60 align-top">
                  <td className="px-3 py-2">
                    <Link href={`/product/${r.id}`} className="font-medium text-accent hover:underline">
                      {r.name}
                    </Link>
                    <div className="mt-0.5 text-xs text-muted">
                      {[
                        r.moleculeClass ? MOLECULE_CLASS_LABELS[r.moleculeClass] : null,
                        r.market ? COMPOUND_MARKET_LABELS[r.market] : null,
                        r.aliases.length > 0 ? `aka ${r.aliases.slice(0, 3).join(', ')}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.rating === 0 ? (
                      <span className="inline-flex items-center gap-2 text-xs text-muted">
                        De-listed <RelistButton productId={r.id} compact />
                      </span>
                    ) : (
                      <InterestRating productId={r.id} rating={r.rating} />
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.marketMinUsdM !== null && r.marketMaxUsdM !== null ? (
                      <span title={r.categoryLevel ? 'Category-level figure' : undefined}>
                        {formatUsdRange({ min: r.marketMinUsdM, max: r.marketMaxUsdM })}
                        {r.categoryLevel ? <span className="text-xs text-yellow-300"> cat.</span> : null}
                      </span>
                    ) : (
                      <span className="text-muted">{r.researchedAt ? '—' : 'not researched'}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.cagrMin !== null && r.cagrMax !== null ? formatPctRange({ min: r.cagrMin, max: r.cagrMax }) : <span className="text-muted">—</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.supplierCount + r.buyerCount > 0 ? `${r.supplierCount} / ${r.buyerCount}` : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-2">{r.sourceCount}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.lastActivity ? formatDate(r.lastActivity) : <span className="text-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
