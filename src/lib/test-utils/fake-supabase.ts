import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '@/lib/types/database';

/**
 * A small in-memory stand-in for the supabase-js query builder, for unit
 * tests: select / insert / update / delete / upsert with eq / in / is / neq
 * filters, maybeSingle / single, and `insert().select().single()`. Rows get
 * an `id` when they have none. Test-only; never imported by app code.
 */
export type Row = Record<string, unknown>;

export function fakeSupabase(tables: Record<string, Row[]>): SupabaseClient<Database> {
  let nextId = 1;

  function query(table: string) {
    const rows = (tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: { kind: 'select' } | { kind: 'delete' } | { kind: 'update'; values: Row } = { kind: 'select' };
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op.kind === 'delete') for (const r of hit) rows.splice(rows.indexOf(r), 1);
      if (op.kind === 'update') for (const r of hit) Object.assign(r, op.values);
      return hit;
    };
    const builder = {
      select: () => builder,
      eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), builder),
      in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), builder),
      is: (col: string, v: null) => (filters.push((r) => (r[col] ?? null) === v), builder),
      neq: (col: string, v: unknown) => (filters.push((r) => r[col] !== v), builder),
      order: () => builder,
      range: () => builder,
      limit: () => builder,
      update: (values: Row) => ((op = { kind: 'update', values }), builder),
      delete: () => ((op = { kind: 'delete' }), builder),
      maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
      upsert: (values: Row | Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }) => {
        const keys = opts.onConflict.split(',');
        for (const v of [values].flat()) {
          const existing = rows.find((r) => keys.every((k) => r[k] === v[k]));
          if (!existing) rows.push({ id: `${table}-${nextId++}`, ...v });
          else if (!opts.ignoreDuplicates) Object.assign(existing, v);
        }
        return Promise.resolve({ data: null, error: null });
      },
      insert: (values: Row) => {
        const row = { id: `${table}-${nextId++}`, ...values };
        rows.push(row);
        const done = { data: row, error: null };
        return {
          select: () => ({ single: () => Promise.resolve(done) }),
          then: (resolve: (v: typeof done) => unknown) => Promise.resolve(resolve(done)),
        };
      },
      then: (resolve: (v: { data: Row[] | null; error: null }) => unknown) => {
        const hit = run();
        return Promise.resolve(resolve({ data: op.kind === 'select' ? hit : null, error: null }));
      },
    };
    return builder;
  }
  return { from: query } as unknown as SupabaseClient<Database>;
}
