import { QueryError, type DbError } from './schema-errors';

/** PostgREST returns at most 1000 rows per request; page through larger tables. */
const PAGE = 1000;

/**
 * Every row of a query, fetched 1000 at a time. `fetchPage(from, to)` runs
 * the query with `.range(from, to)`. Errors throw `QueryError`, which keeps
 * the database error code (see `isMissingSchemaError`).
 */
export async function loadAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: DbError | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new QueryError(error);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}
