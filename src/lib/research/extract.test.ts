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
    const eurPage = 'The European allulose market reached EUR 1.2 billion in 2024, growing 8% a year.';
    const eur = JSON.stringify({
      estimates: [
        { baseValue: 1.2, unit: 'billion', currency: 'EUR', cagrPct: 8, quote: 'The European allulose market reached EUR 1.2 billion in 2024' },
      ],
    });
    const [estimate] = parseResearchReply(eur, eurPage, url).estimates;
    expect(estimate.baseValueUsdM).toBeNull();
    expect(estimate.valueOriginal).toBe('EUR 1.2 billion');
    expect(estimate.cagrPct).toBe(8);
  });

  it('converts billions and drops implausible years and growth rates', () => {
    const bigPage = 'The global sweetener market was valued at USD 1.5 billion in 1850, growing at 900% a year.';
    const big = JSON.stringify({
      estimates: [
        { baseYear: 1850, baseValue: 1.5, unit: 'billion', currency: 'USD', cagrPct: 900, quote: 'The global sweetener market was valued at USD 1.5 billion' },
      ],
    });
    const [estimate] = parseResearchReply(big, bigPage, url).estimates;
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

describe('parseResearchReply figure checks (allulose $236M vs $236B)', () => {
  const page =
    'The global allulose market size was valued at USD 236.0 million in 2024 and is projected to reach USD 1.1 billion by 2032, growing at a CAGR of 21.3% from 2025 to 2032.';
  const quote = 'The global allulose market size was valued at USD 236.0 million in 2024';
  const reply = (estimates: object[]) => JSON.stringify({ estimates });

  it('takes the unit from the page when the model gets it wrong', () => {
    const [e] = parseResearchReply(
      reply([{ baseYear: 2024, baseValue: 236, unit: 'billion', currency: 'USD', quote }]),
      page,
      url,
    ).estimates;
    expect(e.baseValueUsdM).toBe(236);
    expect(e.valueOriginal).toBe('USD 236 million');
  });

  it('resolves current and forecast units separately', () => {
    const [e] = parseResearchReply(
      reply([{ baseYear: 2024, baseValue: 236, forecastYear: 2032, forecastValue: 1.1, unit: 'million', currency: 'USD', cagrPct: 21.3, quote }]),
      page,
      url,
    ).estimates;
    expect(e.baseValueUsdM).toBe(236);
    expect(e.forecastValueUsdM).toBe(1100);
    expect(e.cagrPct).toBe(21.3);
  });

  it('drops figures and growth rates the page does not contain', () => {
    const findings = parseResearchReply(
      reply([{ baseYear: 2024, baseValue: 412, forecastValue: 1.1, unit: 'billion', currency: 'USD', cagrPct: 35, quote }]),
      page,
      url,
    );
    expect(findings.estimates[0].baseValueUsdM).toBeNull();
    expect(findings.estimates[0].forecastValueUsdM).toBe(1100);
    expect(findings.estimates[0].cagrPct).toBeNull();
  });

  it('keeps the smaller of two same-page estimates about 1000x apart', () => {
    // A page that writes the number both ways (e.g. a typo) passes the unit
    // check twice; the 1000x guard removes the slip.
    const typoPage = `${page} Allulose sales hit USD 236 billion in 2024.`;
    const findings = parseResearchReply(
      reply([
        { baseYear: 2024, baseValue: 236, unit: 'million', currency: 'USD', quote },
        { baseYear: 2024, baseValue: 236, unit: 'billion', currency: 'USD', quote },
      ]),
      typoPage,
      url,
    );
    expect(findings.estimates.map((e) => e.baseValueUsdM)).toEqual([236]);
  });
});
