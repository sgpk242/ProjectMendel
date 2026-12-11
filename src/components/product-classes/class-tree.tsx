'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { buildClassMap, searchClasses, type ClassAddition, type ClassMap, type ProductClass } from '@/lib/product-classes/tree';

export type ClassTreeData = {
  description: string;
  additions: ClassAddition[];
  /** Class id → distinct products in it or under it. */
  productCounts: Record<string, number>;
  /** Class id → GRAS notices in it or under it. */
  noticeCounts: Record<string, number>;
  classifiedProducts: number;
  unclassifiedProducts: number;
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * The class map as a collapsible outline: one card per end-use branch,
 * sub-classes indented under guide lines. Search filters to matching
 * classes (with their ancestors); `#<id>` in the URL, or a "see also" link,
 * opens and highlights a class.
 */
export function ClassTree({ data }: { data: ClassTreeData }) {
  const map = useMemo(() => buildClassMap(data.additions), [data.additions]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);

  const visible = useMemo(() => searchClasses(map, query), [map, query]);
  const branches = map.byId.get(map.rootId)!.childIds.map((id) => map.byId.get(id)!);

  function reveal(id: string) {
    const cls = map.byId.get(id);
    if (!cls) return;
    setQuery('');
    setCollapsed((prev) => {
      const next = new Set(prev);
      for (const a of cls.ancestorIds) next.delete(a);
      return next;
    });
    setHighlight(id);
    requestAnimationFrame(() => document.getElementById(`class-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    // Opening the page at a class (#<id>) is a one-time sync with the URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (id) reveal(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const withChildren = map.list.filter((c) => c.childIds.length > 0).map((c) => c.id);

  return (
    <div>
      <p className="text-sm text-muted">
        {map.list.length} classes · {data.classifiedProducts} products classified ·{' '}
        {data.unclassifiedProducts} unclassified
        {data.unclassifiedProducts > 0 ? (
          <>
            {' '}
            (
            <Link href="/maintenance#product-classes" className="text-accent hover:underline">
              classify them on Maintenance
            </Link>
            )
          </>
        ) : null}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search classes and examples (e.g. casein)…"
          className="w-full rounded border border-border bg-background px-3 py-1.5 text-sm sm:w-80"
        />
        <button
          type="button"
          onClick={() => setCollapsed(new Set())}
          className="rounded border border-border px-2 py-1.5 text-sm text-muted hover:text-foreground"
        >
          Expand all
        </button>
        <button
          type="button"
          onClick={() => setCollapsed(new Set(withChildren))}
          className="rounded border border-border px-2 py-1.5 text-sm text-muted hover:text-foreground"
        >
          Collapse all
        </button>
      </div>

      {visible && visible.size === 0 ? <p className="mt-6 text-sm text-muted">No class matches “{query}”.</p> : null}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {branches
          .filter((b) => !visible || visible.has(b.id))
          .map((branch) => (
            <section key={branch.id} className="rounded-lg border border-border bg-surface p-4">
              <ClassNode
                cls={branch}
                map={map}
                data={data}
                collapsed={collapsed}
                visible={visible}
                highlight={highlight}
                onToggle={toggle}
                onReveal={reveal}
              />
            </section>
          ))}
      </div>
      <p className="mt-6 text-xs text-muted">{data.description}</p>
    </div>
  );
}

function ClassNode({
  cls,
  map,
  data,
  collapsed,
  visible,
  highlight,
  onToggle,
  onReveal,
}: {
  cls: ProductClass;
  map: ClassMap;
  data: ClassTreeData;
  collapsed: Set<string>;
  visible: Set<string> | null;
  highlight: string | null;
  onToggle: (id: string) => void;
  onReveal: (id: string) => void;
}) {
  // While searching, everything on the path to a match stays open.
  const open = visible ? true : !collapsed.has(cls.id);
  const children = cls.childIds.map((id) => map.byId.get(id)!).filter((c) => !visible || visible.has(c.id));
  const products = data.productCounts[cls.id] ?? 0;
  const notices = data.noticeCounts[cls.id] ?? 0;
  const isBranch = cls.depth === 1;

  return (
    <div>
      <div
        id={`class-${cls.id}`}
        className={`scroll-mt-24 rounded-md px-2 py-1.5 ${
          highlight === cls.id ? 'ring-2 ring-accent' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {cls.childIds.length > 0 ? (
            <button
              type="button"
              onClick={() => onToggle(cls.id)}
              className="w-4 text-xs text-muted hover:text-foreground"
              aria-label={open ? `Collapse ${cls.name}` : `Expand ${cls.name}`}
            >
              {open ? '▾' : '▸'}
            </button>
          ) : (
            <span className="w-4" />
          )}
          <span className={isBranch ? 'text-base font-semibold tracking-tight' : 'text-sm font-medium'}>{cls.name}</span>
          {cls.added ? (
            <span className="rounded bg-yellow-500/15 px-1.5 text-xs text-yellow-300" title="Added from the GRAS review queue">
              added{cls.addedAt ? ` ${formatDate(cls.addedAt)}` : ''}
            </span>
          ) : null}
          {products > 0 ? (
            <Link href={`/products?class=${encodeURIComponent(cls.id)}`} className="text-xs text-accent hover:underline">
              {products} {products === 1 ? 'product' : 'products'}
            </Link>
          ) : null}
          {notices > 0 ? (
            <span className="text-xs text-muted" title="GRAS notices placed in this class or under it">
              {notices} GRAS
            </span>
          ) : null}
        </div>
        {cls.examples.length > 0 || cls.note || cls.seeAlso.length > 0 ? (
          <div className="ml-6 mt-1 flex flex-wrap items-center gap-1 text-xs">
            {cls.examples.map((e) => (
              <span key={e} className="rounded bg-background px-1.5 py-0.5 text-muted">
                {e}
              </span>
            ))}
            {cls.note ? <span className="italic text-muted">{cls.note}</span> : null}
            {cls.seeAlso.map((id) => (
              <button key={id} type="button" onClick={() => onReveal(id)} className="text-accent hover:underline">
                see also: {map.byId.get(id)?.name ?? id}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {open && children.length > 0 ? (
        <div className="ml-3 mt-1 space-y-1 border-l border-border pl-3">
          {children.map((child) => (
            <ClassNode
              key={child.id}
              cls={child}
              map={map}
              data={data}
              collapsed={collapsed}
              visible={visible}
              highlight={highlight}
              onToggle={onToggle}
              onReveal={onReveal}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
