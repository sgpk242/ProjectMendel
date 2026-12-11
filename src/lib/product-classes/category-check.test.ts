import { describe, expect, it } from 'vitest';

import { categoryCheck } from './category-check';

describe('categoryCheck', () => {
  it('flags families as categories (C16 Biosciences, Novonesis)', () => {
    for (const name of [
      'fatty acids',
      'Fatty alcohols',
      'synbiotics',
      'Prebiotics',
      'probiotics',
      'protein ingredients',
      'food enzymes',
      'specialty oils',
      'amino acids',
      'Human milk oligosaccharides',
      'HMOs',
      'natural colors',
      'texturizing solutions',
      'starter cultures',
    ]) {
      expect(categoryCheck(name), name).toBe('category');
    }
  });

  it('flags class names from the product class map', () => {
    expect(categoryCheck('Cultures & Probiotics')).toBe('category');
    expect(categoryCheck('Rare Sugars & Polyols')).toBe('category');
  });

  it('passes specific products', () => {
    for (const name of [
      'palmitic acid',
      'cetyl alcohol',
      'C16 fatty alcohol',
      "2'-fucosyllactose",
      'Lactobacillus rhamnosus GG',
      'Bifidobacterium animalis subsp. lactis BB-12',
      'galacto-oligosaccharides',
      'rebaudioside M',
      'torula oil',
      'lactase',
      'allulose',
      'omega-3 fatty acids',
      'α-lactalbumin',
    ]) {
      expect(categoryCheck(name), name).toBeNull();
    }
  });

  it('sends a family noun with a specific-looking word to review', () => {
    expect(categoryCheck('marine fatty acids')).toBe('possible');
    expect(categoryCheck('mixed tocopherols')).toBeNull();
  });
});
