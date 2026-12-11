import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import { classifyFamilies, parseFamilyReply } from './family';

describe('parseFamilyReply', () => {
  it('keeps known notices, classes and tracked ids only', () => {
    const reply = `Here: {"notices": {
      "1375": {"shortName": "3-fucosyllactose", "moleculeClass": "oligosaccharide", "family": "human milk oligosaccharides", "tracked": ["p-2fl", "p-unknown"]},
      "1316": {"shortName": "Saccharomyces cerevisiae BY-1574", "moleculeClass": "organism", "family": null, "tracked": []},
      "9999": {"shortName": "stray", "tracked": []},
      "1300": {"shortName": "", "tracked": ["p-2fl"]}
    }}`;
    const result = parseFamilyReply(reply, [1375, 1316, 1300], ['p-2fl']);
    expect(result.get(1375)).toEqual({
      shortName: '3-fucosyllactose',
      moleculeClass: 'oligosaccharide',
      family: 'human milk oligosaccharides',
      trackedProductIds: ['p-2fl'],
    });
    expect(result.get(1316)).toEqual({ shortName: 'Saccharomyces cerevisiae BY-1574', moleculeClass: null, family: null, trackedProductIds: [] });
    expect(result.has(9999)).toBe(false);
    expect(result.has(1300)).toBe(false);
  });

  it('returns nothing for an unparseable reply', () => {
    expect(parseFamilyReply('sorry', [1], []).size).toBe(0);
    expect(parseFamilyReply('{not json}', [1], []).size).toBe(0);
  });
});

describe('classifyFamilies', () => {
  it('batches notices and merges the replies', async () => {
    const notices = Array.from({ length: 20 }, (_, i) => ({ grn: 1000 + i, substance: `substance ${i}`, intendedUse: 'in foods' }));
    const complete = vi.fn(async (_system: string, user: string) => {
      const grns = [...user.matchAll(/"grn":(\d+)/g)].map((m) => m[1]);
      return JSON.stringify({ notices: Object.fromEntries(grns.map((g) => [g, { shortName: `s${g}`, tracked: ['p1'] }])) });
    });
    const result = await classifyFamilies(notices, [{ id: 'p1', name: "2'-fucosyllactose", moleculeClass: 'oligosaccharide' }], complete);
    expect(complete.mock.calls.length).toBeGreaterThan(1); // at most 15 notices per call
    expect(result.size).toBe(20);
    expect(result.get(1019)?.trackedProductIds).toEqual(['p1']);
  });

  it('makes no call without notices', async () => {
    const complete = vi.fn();
    expect((await classifyFamilies([], [], complete)).size).toBe(0);
    expect(complete).not.toHaveBeenCalled();
  });
});
