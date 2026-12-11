import { describe, expect, it } from 'vitest';

import { buildCompanyProfile, type CompanyLink } from './company-profile';

const link = (over: Partial<CompanyLink>): CompanyLink => ({
  id: 'l',
  product_idea_id: 'p1',
  role: 'supplier',
  detail: null,
  source_id: null,
  evidence_url: null,
  quote: null,
  ...over,
});

describe('buildCompanyProfile', () => {
  const products = new Map([
    ['p1', 'stevia'],
    ['p2', 'allulose'],
  ]);

  it('groups products by role, sorted by name, leaving out de-listed products', () => {
    const profile = buildCompanyProfile(
      [
        link({ id: 'a', product_idea_id: 'p1' }),
        link({ id: 'b', product_idea_id: 'p2' }),
        link({ id: 'c', product_idea_id: 'p2', role: 'buyer' }),
        link({ id: 'd', product_idea_id: 'p-delisted' }),
      ],
      products,
      [],
    );
    expect(profile.byRole.map((g) => [g.role, g.products.map((p) => p.productName)])).toEqual([
      ['supplier', ['allulose', 'stevia']],
      ['buyer', ['allulose']],
    ]);
  });

  it('lists only cited sources, newest first, by publish date else capture date', () => {
    const profile = buildCompanyProfile(
      [link({ source_id: 's1' }), link({ id: 'x', product_idea_id: 'p2', source_id: 's2' })],
      products,
      [
        { id: 's1', title: 'Old', published_date: '2025-01-05', captured_at: '2026-12-01T00:00:00Z' },
        { id: 's2', title: 'Undated', published_date: null, captured_at: '2026-03-04T10:00:00Z' },
        { id: 's3', title: 'Uncited', published_date: '2026-12-01', captured_at: '2026-12-01T00:00:00Z' },
      ],
    );
    expect(profile.sources).toEqual([
      { id: 's2', title: 'Undated', date: '2026-03-04' },
      { id: 's1', title: 'Old', date: '2025-01-05' },
    ]);
  });
});
