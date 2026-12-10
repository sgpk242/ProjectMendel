import { describe, expect, it } from 'vitest';

import { activityDate, sortActivity } from './product-activity';

describe('sortActivity', () => {
  it('orders newest first by publish date, falling back to capture date', () => {
    const items = [
      { id: 'a', published_date: '2025-06-01', captured_at: '2026-12-01T10:00:00Z' },
      { id: 'b', published_date: null, captured_at: '2026-03-02T10:00:00Z' },
      { id: 'c', published_date: '2026-11-20', captured_at: '2026-11-21T10:00:00Z' },
    ];
    expect(sortActivity(items).map((i) => i.id)).toEqual(['c', 'b', 'a']);
    expect(activityDate(items[1])).toBe('2026-03-02');
  });
});
