import { describe, expect, it } from 'vitest';

import { QueryError, isMissingSchemaError } from './schema-errors';

describe('isMissingSchemaError', () => {
  it.each(['42703', '42P01', '42883', 'PGRST202', 'PGRST204', 'PGRST205'])('recognizes %s', (code) => {
    expect(isMissingSchemaError({ code, message: 'x' })).toBe(true);
  });

  it('ignores other errors and no error', () => {
    expect(isMissingSchemaError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingSchemaError({ message: 'network' })).toBe(false);
    expect(isMissingSchemaError(null)).toBe(false);
  });

  it('works on a thrown QueryError', () => {
    const err = new QueryError({ code: '42703', message: 'column product_ideas.researched_at does not exist' });
    expect(isMissingSchemaError(err)).toBe(true);
    expect(err.message).toContain('researched_at');
  });
});
