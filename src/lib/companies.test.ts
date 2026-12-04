import { describe, expect, it } from 'vitest';

import { normalizeCompanyName } from './companies';

describe('normalizeCompanyName', () => {
  it.each([
    ['Ginkgo Bioworks, Inc.', 'ginkgo bioworks'],
    ['Ginkgo Bioworks', 'ginkgo bioworks'],
    ['Cargill Incorporated', 'cargill'],
    ['DSM-Firmenich AG', 'dsm-firmenich'],
    ['Amai Proteins Ltd.', 'amai proteins'],
    ['Novonesis A/S', 'novonesis a/s'],
    ['Perfect Day', 'perfect day'],
  ])('normalizes %s', (name, expected) => {
    expect(normalizeCompanyName(name)).toBe(expected);
  });

  it('keeps a name that is only a suffix-like word', () => {
    expect(normalizeCompanyName('Group')).toBe('group');
  });
});
