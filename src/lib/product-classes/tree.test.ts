import { describe, expect, it } from 'vitest';

import {
  BASE_TREE,
  buildClassMap,
  classLabel,
  classPromptList,
  descendantIds,
  isWatched,
  rollupCounts,
  searchClasses,
  slugifyClassId,
  watchedBy,
} from './tree';

describe('flattenTree / buildClassMap', () => {
  const map = buildClassMap();

  it('holds every class in tree.json, root excluded from the list', () => {
    expect(BASE_TREE.schema_version).toBe(1);
    expect(map.rootId).toBe('biomanufactured_products');
    expect(map.byId.size).toBe(65);
    expect(map.list).toHaveLength(64);
    expect(map.list[0].id).toBe('food_beverage_nutrition');
    expect(map.byId.get(map.rootId)!.childIds).toHaveLength(8);
  });

  it('computes depth, ancestors and path', () => {
    const hmos = map.byId.get('hmos')!;
    expect(hmos.depth).toBe(3);
    expect(hmos.ancestorIds).toEqual(['food_beverage_nutrition', 'infant_medical_nutrition']);
    expect(hmos.path).toEqual(['Food, Beverage & Nutrition', 'Infant & Medical Nutrition', 'Human Milk Oligosaccharides']);
    expect(hmos.examples).toContain("2'-FL");
    expect(map.byId.get('food_beverage_nutrition')!.path).toEqual(['Food, Beverage & Nutrition']);
    expect(map.byId.get('feed_protein')!.seeAlso).toEqual(['biomass_proteins', 'specialty_lipids']);
  });

  it('merges additions under their parent, including additions under additions; drops orphans', () => {
    const m = buildClassMap([
      { classId: 'bacteriocin_subtypes', parentId: 'bacteriocins', name: 'Subtypes', examples: [], note: null, createdAt: null },
      { classId: 'bacteriocins', parentId: 'acidulants_preservatives', name: 'Bacteriocins', examples: ['Nisin'], note: null, createdAt: '2026-12-11' },
      { classId: 'orphan', parentId: 'missing', name: 'Orphan', examples: [], note: null, createdAt: null },
    ]);
    const b = m.byId.get('bacteriocins')!;
    expect(b).toMatchObject({ added: true, addedAt: '2026-12-11', depth: 3, parentId: 'acidulants_preservatives' });
    expect(m.byId.get('bacteriocin_subtypes')!.ancestorIds).toEqual(['food_beverage_nutrition', 'acidulants_preservatives', 'bacteriocins']);
    expect(m.byId.has('orphan')).toBe(false);
    // Tree order: the addition sits right after its parent's base children.
    const ids = m.list.map((c) => c.id);
    expect(ids.indexOf('bacteriocins')).toBe(ids.indexOf('acidulants_preservatives') + 1);
  });
});

describe('watching', () => {
  const map = buildClassMap();
  it('a class is watched when it or an ancestor is', () => {
    expect(watchedBy(map, 'hmos', new Set(['food_beverage_nutrition']))).toBe('food_beverage_nutrition');
    expect(watchedBy(map, 'hmos', new Set(['hmos', 'food_beverage_nutrition']))).toBe('hmos');
    expect(isWatched(map, 'hmos', new Set(['sweeteners']))).toBe(false);
    expect(isWatched(map, null, new Set(['hmos']))).toBe(false);
    expect(isWatched(map, 'unknown', new Set(['unknown']))).toBe(false);
  });

  it('descendantIds includes the class itself', () => {
    expect(descendantIds(map, 'sweeteners')).toEqual(['sweeteners', 'steviol_mogrosides', 'sweet_proteins', 'rare_sugars_polyols']);
  });
});

describe('labels and prompt', () => {
  const map = buildClassMap();
  it('labels with the last two levels unless full', () => {
    expect(classLabel(map, 'hmos')).toBe('Infant & Medical Nutrition › Human Milk Oligosaccharides');
    expect(classLabel(map, 'hmos', { full: true })).toBe('Food, Beverage & Nutrition › Infant & Medical Nutrition › Human Milk Oligosaccharides');
    expect(classLabel(map, 'nope')).toBe('nope');
  });

  it('lists one line per class with examples and notes', () => {
    const lines = classPromptList(map).split('\n');
    expect(lines).toHaveLength(64);
    expect(lines).toContain("hmos: Food, Beverage & Nutrition › Infant & Medical Nutrition › Human Milk Oligosaccharides (2'-FL, 3-FL, LNT, LNnT, 3'-SL, 6'-SL)");
    expect(lines.find((l) => l.startsWith('cultures_probiotics:'))).toMatch(/\[.+\]$/);
  });
});

describe('slugifyClassId', () => {
  it('makes a unique snake_case id', () => {
    expect(slugifyClassId('Bacteriocins & Antimicrobial Peptides', new Set())).toBe('bacteriocins_and_antimicrobial_peptides');
    expect(slugifyClassId('Hmos', new Set(['hmos']))).toBe('hmos_2');
    expect(slugifyClassId('Hmos', new Set(['hmos', 'hmos_2']))).toBe('hmos_3');
    expect(slugifyClassId('Café ', new Set())).toBe('cafe');
    expect(slugifyClassId('!!!', new Set())).toBe('class');
  });
});

describe('rollupCounts', () => {
  it('counts distinct items per class including sub-classes', () => {
    const map = buildClassMap();
    const counts = rollupCounts(
      map,
      new Map([
        ['hmos', new Set(['p1', 'p2'])],
        ['bioactive_milk_proteins', new Set(['p2', 'p3'])],
        ['sweet_proteins', new Set(['p4'])],
      ]),
    );
    expect(counts.get('hmos')).toBe(2);
    expect(counts.get('infant_medical_nutrition')).toBe(3); // p2 once
    expect(counts.get('food_beverage_nutrition')).toBe(4);
    expect(counts.get('biomanufactured_products')).toBe(4);
    expect(counts.get('bioenergy_fuels')).toBe(0);
  });
});

describe('searchClasses', () => {
  const map = buildClassMap();
  it('returns null for an empty query', () => {
    expect(searchClasses(map, '  ')).toBeNull();
  });
  it('matches names and examples, keeping ancestors and sub-classes', () => {
    const casein = searchClasses(map, 'casein')!;
    expect(casein.has('dairy_proteins')).toBe(true);
    expect(casein.has('animal_free_proteins')).toBe(true);
    expect(casein.has('food_beverage_nutrition')).toBe(true);
    expect(casein.has('egg_proteins')).toBe(false);
    const sweet = searchClasses(map, 'sweeteners')!;
    expect(sweet.has('sweet_proteins')).toBe(true);
    expect(searchClasses(map, 'zzzz')!.size).toBe(0);
  });
});
