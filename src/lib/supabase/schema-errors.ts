/**
 * Recognizing "the live database is missing a migration" errors, so pages
 * can say "run npm run db:push" instead of crashing or showing a misleading
 * empty / not-found state.
 */

/**
 * Postgres: 42703 undefined column, 42P01 undefined table, 42883 undefined
 * function. PostgREST: PGRST202 function, PGRST204 column, PGRST205 table
 * not in its schema cache.
 */
const MISSING_SCHEMA_CODES = new Set(['42703', '42P01', '42883', 'PGRST202', 'PGRST204', 'PGRST205']);

export type DbError = { code?: string | null; message: string };

export function isMissingSchemaError(error: DbError | null | undefined): boolean {
  return Boolean(error?.code && MISSING_SCHEMA_CODES.has(error.code));
}

/** An error that keeps the database error's code, so callers can test it. */
export class QueryError extends Error {
  readonly code: string | null;
  constructor(error: DbError) {
    super(error.message);
    this.code = error.code ?? null;
  }
}
