import { describe, expect, it } from 'vitest';

import { activityDate, addedEvent, latestDate, sortActivity } from './product-activity';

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

describe('latestDate', () => {
  it('takes the latest day across dates and timestamps', () => {
    expect(latestDate(['2025-06-01', '2026-12-11T09:30:00Z', null, '2026-03-02'])).toBe('2026-12-11');
    expect(latestDate([null, undefined])).toBeNull();
  });
});

describe('addedEvent', () => {
  const created = '2026-12-11T12:00:00Z';

  it('dates the product by its creation and finds what created it', () => {
    const event = addedEvent(created, [
      { kind: 'source', at: '2026-11-01T10:00:00Z', sourceId: 's1', title: 'Older article' },
      { kind: 'gras', at: '2026-12-11T12:00:02Z', grn: 1375, notifier: 'Cataya Bio' },
    ]);
    expect(event).toEqual({ date: '2026-12-11', origin: { kind: 'gras', at: '2026-12-11T12:00:02Z', grn: 1375, notifier: 'Cataya Bio' } });
  });

  it('picks the closest record when several are near', () => {
    const event = addedEvent(created, [
      { kind: 'company', at: '2026-12-11T12:04:00Z', companyId: 'c1', companyName: 'Bonumose' },
      { kind: 'source', at: '2026-12-11T11:59:50Z', sourceId: 's2', title: 'Launch' },
    ]);
    expect(event.origin).toMatchObject({ kind: 'source', sourceId: 's2' });
  });

  it('leaves the origin unknown when nothing was made at that moment', () => {
    expect(addedEvent(created, [{ kind: 'gras', at: '2026-12-12T12:00:00Z', grn: 1, notifier: null }]).origin).toEqual({ kind: 'unknown' });
  });
});
