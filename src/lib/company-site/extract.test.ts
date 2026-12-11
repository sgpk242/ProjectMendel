import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: vi.fn() }));

import type { Complete } from '@/lib/product-classes/classify';

import { pagesPrompt, parseSiteReply, readCompanySite, type SitePage } from './extract';

const company = { name: 'Bonumose', website: 'https://www.bonumose.com/' };
const pages: SitePage[] = [
  {
    url: 'https://www.bonumose.com/',
    title: 'Bonumose',
    text: 'Bonumose makes rare sugars from starch using enzymes. Our first product is tagatose, sold as Tagatesse in partnership with Ingredion. Allulose is in development at pilot scale.',
  },
  {
    url: 'https://www.bonumose.com/about',
    title: 'About',
    text: 'Bonumose is headquartered in Charlottesville, Virginia, USA. Founded by enzyme engineers.',
  },
  {
    url: 'https://news.example.com/rare-sugars',
    title: 'Rare sugars roundup',
    text: 'Bonumose launched tagatose last year. Meanwhile Samyang sells allulose under the Nexweet brand.',
  },
];

const reply = (body: object) => JSON.stringify(body);

describe('parseSiteReply', () => {
  it('sets families aside, by the model\'s level or the word check, and flags names that may be one', () => {
    const famPages: SitePage[] = [
      {
        url: 'https://www.bonumose.com/',
        title: 'Bonumose',
        text: 'Bonumose makes rare sugars and specialty sweeteners. We sell rare sugars to beverage makers. Our probiotics range is growing. Starch-derived sweeteners are in development. Tagatose is our first product.',
      },
    ];
    const result = parseSiteReply(
      reply({
        products: [
          { name: 'Rare sugars', level: 'family', role: 'sells', quote: 'We sell rare sugars to beverage makers.', page: 1 },
          { name: 'Probiotics', level: 'product', role: 'sells', quote: 'Our probiotics range is growing.', page: 1 },
          { name: 'Starch-derived sweeteners', level: 'product', role: 'developing', quote: 'Starch-derived sweeteners are in development.', page: 1 },
          { name: 'Tagatose', level: 'product', role: 'sells', quote: 'Tagatose is our first product.', page: 1 },
        ],
      }),
      famPages,
      company,
    );
    expect(result.families).toEqual(['Rare sugars', 'Probiotics']);
    expect(result.products.map((p) => [p.name, p.possibleCategory])).toEqual([
      ['Starch-derived sweeteners', true],
      ['Tagatose', false],
    ]);
  });

  it('keeps fields and products whose quotes are on the cited page', () => {
    const result = parseSiteReply(
      reply({
        name: { value: 'Bonumose', quote: 'Bonumose makes rare sugars', page: 1 },
        description: { text: 'Makes rare sugars such as tagatose from starch with enzymes.', quote: 'Bonumose makes rare sugars from starch using enzymes.', page: 1 },
        headquarters: { city: 'Charlottesville', country: 'USA', quote: 'Bonumose is headquartered in Charlottesville, Virginia, USA.', page: 2 },
        products: [
          { name: 'Tagatose', aliases: [], brands: ['Tagatesse'], role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse in partnership with Ingredion.', page: 1 },
          { name: 'Allulose', aliases: ['psicose'], brands: [], role: 'developing', quote: 'Allulose is in development at pilot scale.', page: 1 },
        ],
      }),
      pages,
      company,
    );
    expect(result.profile.name?.value).toBe('Bonumose');
    expect(result.profile.description?.evidence.url).toBe('https://www.bonumose.com/');
    expect(result.profile.headquarters).toEqual({
      value: 'Charlottesville, USA',
      evidence: { url: 'https://www.bonumose.com/about', quote: 'Bonumose is headquartered in Charlottesville, Virginia, USA.' },
    });
    expect(result.products.map((p) => [p.name, p.role, p.brands])).toEqual([
      ['Tagatose', 'supplier', ['Tagatesse']],
      ['Allulose', 'developer', []],
    ]);
  });

  it('drops anything whose quote is not on its page, or names something else', () => {
    const result = parseSiteReply(
      reply({
        description: { text: 'A sugar company.', quote: 'We are the leading global sugar company with 40 plants.', page: 1 },
        headquarters: { city: 'Boston', country: 'USA', quote: 'Bonumose is headquartered in Charlottesville, Virginia, USA.', page: 2 },
        products: [
          { name: 'Erythritol', role: 'sells', quote: 'Erythritol is made by fermentation at our plants.', page: 1 },
          { name: 'Trehalose', role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse in partnership with Ingredion.', page: 1 },
          { name: 'Tagatose', role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse in partnership with Ingredion.', page: 9 },
        ],
      }),
      pages,
      company,
    );
    expect(result.profile.description).toBeNull();
    // A quote that doesn't name the city or country it claims.
    expect(result.profile.headquarters).toBeNull();
    expect(result.products).toEqual([]);
  });

  it('on another site, keeps only products quoted next to the company name', () => {
    const result = parseSiteReply(
      reply({
        products: [
          { name: 'Tagatose', role: 'sells', quote: 'Bonumose launched tagatose last year.', page: 3 },
          { name: 'Allulose', brands: ['Nexweet'], role: 'sells', quote: 'Meanwhile Samyang sells allulose under the Nexweet brand.', page: 3 },
        ],
      }),
      pages,
      company,
    );
    expect(result.products.map((p) => p.name)).toEqual(['Tagatose']);
  });

  it('dedupes products and survives a reply that is not JSON', () => {
    const product = { name: 'Tagatose', role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse', page: 1 };
    expect(parseSiteReply(reply({ products: [product, { ...product, name: 'tagatose' }] }), pages, company).products).toHaveLength(1);
    expect(parseSiteReply('sorry', pages, company)).toEqual({
      profile: { name: null, description: null, headquarters: null },
      products: [],
      families: [],
    });
  });
});

describe('pagesPrompt / readCompanySite', () => {
  it('numbers the pages and fits them in the budget', () => {
    const prompt = pagesPrompt('Bonumose', [{ url: 'https://a.com/', title: null, text: 'x'.repeat(5000) }, pages[1]], 1000);
    expect(prompt).toContain('[Page 1] https://a.com/');
    expect(prompt).toContain('[Page 2] https://www.bonumose.com/about — About');
    expect(prompt.length).toBeLessThan(1300);
  });

  it('asks once and parses the reply', async () => {
    const complete = vi.fn<Complete>(async () =>
      reply({ products: [{ name: 'Tagatose', role: 'sells', quote: 'Our first product is tagatose, sold as Tagatesse', page: 1 }] }),
    );
    const result = await readCompanySite(company, pages.slice(0, 1), { withProfile: false, complete });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0][0]).not.toContain('"headquarters"');
    expect(result.products).toHaveLength(1);
  });
});
