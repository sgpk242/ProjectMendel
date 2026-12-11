import { buildClassMap, type ClassMap } from './tree';

/**
 * Whether a product name is a family of products rather than one product:
 * "fatty acids", "probiotics", "protein ingredients" name families;
 * "palmitic acid", "cetyl alcohol", "2'-fucosyllactose" and
 * "Lactobacillus rhamnosus GG" name products. Word-based, no model call.
 *
 * - 'category': plainly a family: a class name on the product class map,
 *   or a plural family noun ("acids", "probiotics") with only generic words
 *   before it ("fatty", "protein", "food"). Never added as a product.
 * - 'possible': a plural family noun with something more specific before it
 *   ("marine omega oils"). Mixtures sold as one ingredient can look like
 *   this, so a human decides (review queue) where there is one.
 * - null: reads as one product.
 */
export type CategoryVerdict = 'category' | 'possible' | null;

/** Plural nouns that name families of products. */
const FAMILY_HEADS = new Set([
  'acids',
  'alcohols',
  'aldehydes',
  'esters',
  'ketones',
  'lipids',
  'fats',
  'oils',
  'sugars',
  'polyols',
  'sweeteners',
  'oligosaccharides',
  'polysaccharides',
  'carbohydrates',
  'fibers',
  'fibres',
  'proteins',
  'peptides',
  'enzymes',
  'amino acids',
  'vitamins',
  'minerals',
  'antioxidants',
  'carotenoids',
  'pigments',
  'colors',
  'colours',
  'colorants',
  'flavors',
  'flavours',
  'fragrances',
  'aromas',
  'probiotics',
  'prebiotics',
  'synbiotics',
  'postbiotics',
  'biotics',
  'cultures',
  'strains',
  'microbes',
  'bacteria',
  'yeasts',
  'ingredients',
  'solutions',
  'products',
  'chemicals',
  'materials',
  'polymers',
  'bioplastics',
  'plastics',
  'biosurfactants',
  'surfactants',
  'solvents',
  'fuels',
  'biofuels',
  'actives',
  'additives',
  'emulsifiers',
  'hydrocolloids',
  'texturizers',
  'texturants',
  'preservatives',
  'nutrients',
  'supplements',
  'nutraceuticals',
  'biologics',
  'therapeutics',
  'apis',
  'intermediates',
  'biostimulants',
  'biofertilizers',
  'biopesticides',
  'biologicals',
  'hmos',
  'blends',
  'systems',
  'platforms',
  'technologies',
]);

/** Words that say what kind of family, not which product. */
const GENERIC_WORDS = new Set([
  'fatty',
  'amino',
  'organic',
  'nucleic',
  'essential',
  'specialty',
  'speciality',
  'functional',
  'natural',
  'nature',
  'identical',
  'novel',
  'bio',
  'bio-based',
  'biobased',
  'renewable',
  'sustainable',
  'fermented',
  'fermentation',
  'derived',
  'microbial',
  'plant',
  'plant-based',
  'animal',
  'animal-free',
  'dairy',
  'milk',
  'human',
  'food',
  'feed',
  'beverage',
  'nutrition',
  'nutritional',
  'health',
  'baking',
  'brewing',
  'household',
  'industrial',
  'technical',
  'agricultural',
  'pharmaceutical',
  'cosmetic',
  'personal',
  'care',
  'protein',
  'enzyme',
  'oil',
  'sugar',
  'fiber',
  'fibre',
  'starter',
  'dietary',
  'alternative',
  'alternatives',
  'advanced',
  'high',
  'performance',
  'value',
  'added',
  'chain',
  'long',
  'medium',
  'short',
  'rare',
  'low',
  'calorie',
  'and',
  '&',
  'other',
  'various',
  'our',
  'new',
  'next',
  'generation',
  'precision',
  'sweet',
  'healthy',
  'clean',
  'label',
  'texturizing',
  'texturising',
  'sweetening',
  'flavor',
  'flavour',
  'color',
  'colour',
  'specialty-',
  'omega',
]);

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}&'\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Cultures & Probiotics" → "cultures & probiotics", "cultures", "probiotics". */
function classNames(map: ClassMap): Set<string> {
  const names = new Set<string>();
  for (const cls of map.list) {
    const whole = normalize(cls.name);
    names.add(whole);
    for (const part of whole.split(/\s*(?:&|\band\b|,|\/)\s*/)) if (part.includes(' ') || part.endsWith('s')) names.add(part);
  }
  return names;
}

let baseNames: Set<string> | null = null;

export function categoryCheck(name: string, map?: ClassMap): CategoryVerdict {
  const text = normalize(name);
  if (!text) return null;
  const names = map ? classNames(map) : (baseNames ??= classNames(buildClassMap()));
  if (names.has(text)) return 'category';

  const words = text.split(' ');
  // The head noun: the last word, or the last two ("amino acids").
  const lastTwo = words.slice(-2).join(' ');
  const headWords = words.length >= 2 && FAMILY_HEADS.has(lastTwo) ? 2 : FAMILY_HEADS.has(words.at(-1)!) ? 1 : 0;
  if (headWords === 0) return null;

  const modifiers = words.slice(0, words.length - headWords);
  // Digits, primes and Greek letters pin down a compound (C16, 2'-, α-).
  if (modifiers.some((w) => /[\d'α-ωΑ-Ω]/.test(w))) return null;
  if (modifiers.every((w) => GENERIC_WORDS.has(w) || FAMILY_HEADS.has(w) || FAMILY_HEADS.has(`${w}s`))) return 'category';
  return 'possible';
}
