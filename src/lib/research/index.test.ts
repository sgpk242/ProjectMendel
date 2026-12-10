import { describe, expect, it, vi } from 'vitest';

vi.mock('groq-sdk', () => ({ default: class {} }));

import { MAX_RESEARCH_PAGES, researchProduct, type SearchFn } from './index';

const marketPage =
  'The global brazzein market was valued at USD 12 million in 2024 and is expected to reach USD 40 million by 2030, at a CAGR of 22%.';
const companyPage = 'Oobli produces sweet proteins by precision fermentation. Ingredion signed a deal to distribute them.';
const categoryPage =
  'The high-intensity sweeteners market was valued at USD 3.1 billion in 2024 and will grow at a CAGR of 5.2% through 2032.';

/** Fake Groq: answers by the page URL and system prompt. */
function fakeClient(replies: Record<string, object>) {
  const create = vi.fn(async (req: { messages: { content: string }[] }) => {
    const system = req.messages[0].content;
    const url = /Page: (\S+)/.exec(req.messages[1].content)![1];
    const body = system.startsWith('Name the market category') ? replies.category : (replies[url] ?? {});
    return { choices: [{ message: { content: JSON.stringify(body ?? {}) } }] };
  });
  return { create, client: { chat: { completions: { create } } } as never };
}

const subject = { names: ['brazzein', 'Oobli sweet protein'], description: 'A sweet protein.', pubchemCid: null };

describe('researchProduct', () => {
  it('collects estimates, companies and applications from quoted pages', async () => {
    const search: SearchFn = vi.fn(async (query: string) => {
      if (query.includes('market size CAGR')) return [{ url: 'https://wire.test/market', content: marketPage }];
      if (query.includes('producer')) return [{ url: 'https://news.test/oobli', content: companyPage }];
      return [];
    });
    const { client } = fakeClient({
      'https://wire.test/market': {
        estimates: [{ baseYear: 2024, baseValue: 12, forecastYear: 2030, forecastValue: 40, unit: 'million', currency: 'USD', cagrPct: 22, quote: marketPage }],
      },
      'https://news.test/oobli': {
        companies: [
          { name: 'Oobli', role: 'supplier', quote: 'Oobli produces sweet proteins by precision fermentation.' },
          { name: 'Ingredion', role: 'buyer', detail: 'distribution deal', quote: 'Ingredion signed a deal to distribute them.' },
        ],
      },
    });

    const findings = await researchProduct(subject, { search, client, pubchemUses: async () => null });
    expect(findings.estimates).toHaveLength(1);
    expect(findings.estimates[0]).toMatchObject({ scope: 'product', baseValueUsdM: 12, cagrPct: 22 });
    expect(findings.companies.map((c) => c.name)).toEqual(['Oobli', 'Ingredion']);
    expect(search).toHaveBeenCalledWith(expect.stringContaining('"Oobli sweet protein"'), expect.anything());
  });

  it('falls back to the parent category when no product estimate is found', async () => {
    const search: SearchFn = vi.fn(async (query: string) =>
      query.includes('"high-intensity sweeteners"') ? [{ url: 'https://wire.test/his', content: categoryPage }] : [],
    );
    const { client } = fakeClient({
      category: { category: 'high-intensity sweeteners' },
      'https://wire.test/his': {
        estimates: [{ baseYear: 2024, baseValue: 3.1, unit: 'billion', currency: 'USD', cagrPct: 5.2, quote: categoryPage }],
        companies: [{ name: 'Tate & Lyle', role: 'supplier', quote: categoryPage }],
      },
    });

    const findings = await researchProduct(subject, { search, client, pubchemUses: async () => null });
    expect(findings.estimates).toEqual([
      expect.objectContaining({ scope: 'category', scopeLabel: 'high-intensity sweeteners', baseValueUsdM: 3100 }),
    ]);
    // Companies on a category page aren't this product's.
    expect(findings.companies).toEqual([]);
  });

  it(`reads at most ${MAX_RESEARCH_PAGES} pages`, async () => {
    let n = 0;
    const search: SearchFn = async (_q, { limit }) =>
      Array.from({ length: limit + 3 }, () => ({ url: `https://p.test/${n++}`, content: 'nothing useful here' }));
    const { create, client } = fakeClient({ category: { category: 'sweeteners' } });
    const findings = await researchProduct(subject, { search, client, pubchemUses: async () => null });
    expect(findings.pagesRead).toBeLessThanOrEqual(MAX_RESEARCH_PAGES);
    // One call per page read, plus the category question.
    expect(create).toHaveBeenCalledTimes(findings.pagesRead + 1);
  });

  it('adds applications from PubChem for compounds with a CID', async () => {
    const uses = 'Used as a flavoring agent in chewing gum and confectionery.';
    const { client } = fakeClient({
      category: {},
      'https://pubchem.test/uses': {
        applications: [{ category: 'food_beverage', application: 'flavoring in chewing gum', quote: uses }],
      },
    });
    const findings = await researchProduct(
      { names: ['vanillin'], description: null, pubchemCid: 1183 },
      { search: async () => [], client, pubchemUses: async () => ({ text: uses, url: 'https://pubchem.test/uses' }) },
    );
    expect(findings.applications.map((a) => a.application)).toEqual(['flavoring in chewing gum']);
  });
});
