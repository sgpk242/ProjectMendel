import { describe, expect, it } from 'vitest';

import { formatLastRun } from './last-run';

const now = new Date('2026-12-10T18:00:00Z');

describe('formatLastRun', () => {
  it('says never run for a query without a run', () => {
    expect(formatLastRun(null, now)).toBe('Never run');
  });

  it.each([
    ['2026-12-10T17:59:40Z', 'just now'],
    ['2026-12-10T17:35:00Z', '25 min ago'],
    ['2026-12-10T15:00:00Z', '3 h ago'],
    ['2026-12-09T12:00:00Z', '1 day ago'],
    ['2026-12-01T12:00:00Z', '9 days ago'],
  ])('describes %s as %s', (iso, ago) => {
    expect(formatLastRun(iso, now)).toMatch(new RegExp(`^Dec \\d+, \\d+:\\d{2} (AM|PM) \\(${ago}\\)$`));
  });
});
