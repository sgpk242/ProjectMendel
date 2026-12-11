import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import { classifyIntoClasses, parseClassMapReply } from './classify';
import { buildClassMap } from './tree';

const map = buildClassMap();

describe('parseClassMapReply', () => {
  it('keeps known classes, clamps confidence and reads notice fields', () => {
    const reply = `Sure: {"items": {
      "1": {"classes": ["hmos", "made_up", "hmos", "infant_medical_nutrition"], "confidence": 0.93, "proposed": null, "shortName": "3-FL", "moleculeClass": "oligosaccharide"},
      "2": {"classes": ["biomass_proteins"], "confidence": 55, "proposed": {"name": "Mycelium Ingredients", "parent": "animal_free_proteins", "reason": "No fungal class"}, "shortName": "mycelium", "moleculeClass": "nonsense"},
      "3": {"classes": ["made_up"], "confidence": 0.9},
      "4": {"classes": ["hmos"], "confidence": 1.7, "family": true},
      "9": {"classes": ["hmos"], "confidence": 0.9}
    }}`;
    const r = parseClassMapReply(reply, 4, map, 'notice');
    expect(r.get(1)).toEqual({
      classIds: ['hmos', 'infant_medical_nutrition'],
      confidence: 0.93,
      shortName: '3-FL',
      moleculeClass: 'oligosaccharide',
      proposedClass: null,
      isFamily: false,
    });
    expect(r.get(2)).toEqual({
      classIds: ['biomass_proteins'],
      confidence: 0.55,
      shortName: 'mycelium',
      moleculeClass: null,
      proposedClass: { name: 'Mycelium Ingredients', parentId: 'animal_free_proteins', reason: 'No fungal class' },
      isFamily: false,
    });
    // No valid class: nothing to be confident about.
    expect(r.get(3)).toMatchObject({ classIds: [], confidence: 0 });
    expect(r.get(4)!.confidence).toBe(1);
    expect(r.get(4)!.isFamily).toBe(true);
    expect(r.has(9)).toBe(false);
  });

  it('falls back to the best class\'s parent for a proposal with an unknown parent; drops notice fields for products', () => {
    const reply = `{"items": {"1": {"classes": ["sweet_proteins"], "confidence": 0.4, "proposed": {"name": "Taste proteins", "parent": "nope"}, "shortName": "x"}}}`;
    const r = parseClassMapReply(reply, 1, map, 'product').get(1)!;
    expect(r.proposedClass).toEqual({ name: 'Taste proteins', parentId: 'sweeteners', reason: null });
    expect(r.shortName).toBeNull();
  });

  it('keeps the confidence of an item with only a proposed class', () => {
    const reply = `{"items": {"1": {"classes": [], "confidence": 0.6, "proposed": {"name": "Bacteriocins", "parent": "acidulants_preservatives"}}}}`;
    expect(parseClassMapReply(reply, 1, map, 'notice').get(1)).toMatchObject({ classIds: [], confidence: 0.6 });
  });

  it('returns nothing for an unparseable reply', () => {
    expect(parseClassMapReply('sorry', 1, map, 'product').size).toBe(0);
    expect(parseClassMapReply('{oops}', 1, map, 'product').size).toBe(0);
  });
});

describe('classifyIntoClasses', () => {
  it('numbers items per batch and maps results back to their keys', async () => {
    const complete = vi.fn(async (system: string, user: string) => {
      expect(system).toContain('hmos: Food, Beverage & Nutrition');
      const n = (user.match(/"n":/g) ?? []).length;
      const items = Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), { classes: ['hmos'], confidence: 0.8 }]));
      return JSON.stringify({ items });
    });
    const items = Array.from({ length: 45 }, (_, i) => ({ key: `p${i}`, name: `Product ${i}`, context: 'An ingredient.' }));
    const result = await classifyIntoClasses(items, map, 'product', complete);
    expect(result.size).toBe(45);
    expect(result.get('p44')).toMatchObject({ classIds: ['hmos'], confidence: 0.8 });
    expect(complete.mock.calls.length).toBeGreaterThanOrEqual(3); // at most 20 per call
  });

  it('keeps each request within the free-tier token limit', async () => {
    const sizes: number[] = [];
    const complete = vi.fn(async (system: string, user: string, maxTokens: number) => {
      sizes.push(Math.ceil((system.length + user.length) / 3) + maxTokens);
      return '{"items": {}}';
    });
    const items = Array.from({ length: 30 }, (_, i) => ({ key: String(i), name: 'Recombinant protein '.repeat(10), context: 'Intended use '.repeat(20) }));
    await classifyIntoClasses(items, map, 'notice', complete);
    for (const s of sizes) expect(s).toBeLessThanOrEqual(8000);
  });
});
