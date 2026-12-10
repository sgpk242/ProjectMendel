import { describe, expect, it } from 'vitest';

import { parseCategoryReply, parseResearchReply } from './extract';

const page = `The global rebaudioside M market was valued at USD 312.5 million in 2024 and is projected to reach USD 845 million by 2031, growing at a CAGR of 15.3%, according to Acme Research. North America held the largest share, followed by Europe and Asia Pacific.
Cargill supplies EverSweet stevia sweetener made by fermentation. The Coca-Cola Company uses Reb M in reduced-sugar sodas.
It is mainly used for sugar reduction in beverages.`;
const url = 'https://www.globenewswire.com/news/reb-m-market';

describe('parseResearchReply', () => {
  const reply = JSON.stringify({
    estimates: [
      {
        publisher: 'Acme Research',
        publishedYear: 2025,
        baseYear: 2024,
        baseValue: 312.5,
        forecastYear: 2031,
        forecastValue: 845,
        unit: 'million',
        currency: 'usd',
        cagrPct: 15.3,
        geographies: ['North America', 'Europe', 'Asia Pacific', 'Europe'],
        largestRegion: 'North America',
        quote: 'The global rebaudioside M market was valued at USD 312.5 million in 2024',
      },
      { baseValue: 2, unit: 'billion', currency: 'USD', quote: 'An invented sentence that is not on the page at all' },
    ],
    companies: [
      { name: 'Cargill', role: 'supplier', detail: 'EverSweet', quote: 'Cargill supplies EverSweet stevia sweetener made by fermentation.' },
      { name: 'The Coca-Cola Company', role: 'buyer', detail: null, quote: 'The Coca-Cola Company uses Reb M in reduced-sugar sodas.' },
      { name: 'Ghost Co', role: 'investor', quote: 'Cargill supplies EverSweet stevia sweetener made by fermentation.' },
    ],
    applications: [
      { category: 'food_beverage', application: 'sugar reduction in beverages', quote: 'It is mainly used for sugar reduction in beverages.' },
      { category: 'space_travel', application: 'x', quote: 'It is mainly used for sugar reduction in beverages.' },
    ],
  });

  it('keeps quote-verified items and converts USD figures to millions', () => {
    const findings = parseResearchReply(reply, page, url);
    expect(findings.estimates).toEqual([
      expect.objectContaining({
        publisher: 'Acme Research',
        baseYear: 2024,
        baseValueUsdM: 312.5,
        forecastYear: 2031,
        forecastValueUsdM: 845,
        cagrPct: 15.3,
        currency: 'USD',
        geographies: ['North America', 'Europe', 'Asia Pacific'],
        largestRegion: 'North America',
        evidenceUrl: url,
      }),
    ]);
    expect(findings.companies.map((c) => [c.name, c.role])).toEqual([
      ['Cargill', 'supplier'],
      ['The Coca-Cola Company', 'buyer'],
    ]);
    expect(findings.applications.map((a) => a.application)).toEqual(['sugar reduction in beverages']);
  });

  it('keeps a non-USD estimate as written but leaves its USD values empty', () => {
    const eur = JSON.stringify({
      estimates: [
        { baseValue: 1.2, unit: 'billion', currency: 'EUR', cagrPct: 8, quote: 'The global rebaudioside M market was valued at USD 312.5 million' },
      ],
    });
    const [estimate] = parseResearchReply(eur, page, url).estimates;
    expect(estimate.baseValueUsdM).toBeNull();
    expect(estimate.valueOriginal).toBe('EUR 1.2 billion');
    expect(estimate.cagrPct).toBe(8);
  });

  it('converts billions and drops implausible years and growth rates', () => {
    const big = JSON.stringify({
      estimates: [
        { baseYear: 1850, baseValue: 1.5, unit: 'billion', currency: 'USD', cagrPct: 900, quote: 'The global rebaudioside M market was valued at USD 312.5 million' },
      ],
    });
    const [estimate] = parseResearchReply(big, page, url).estimates;
    expect(estimate.baseValueUsdM).toBe(1500);
    expect(estimate.baseYear).toBeNull();
    expect(estimate.cagrPct).toBeNull();
  });

  it('returns nothing for a malformed reply', () => {
    expect(parseResearchReply('not json', page, url)).toEqual({ estimates: [], companies: [], applications: [] });
  });
});

describe('parseCategoryReply', () => {
  it('reads the category', () => {
    expect(parseCategoryReply('{"category": " high-intensity sweeteners "}')).toBe('high-intensity sweeteners');
    expect(parseCategoryReply('nope')).toBeNull();
  });
});
