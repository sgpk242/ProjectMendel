import { describe, expect, it } from 'vitest';

import adm from './__fixtures__/adm.json';
import tateAndLyle from './__fixtures__/tateandlyle.json';
import {
  findDuplicateCompany,
  guessCompanyName,
  homepageFor,
  pageLinks,
  pickProfilePages,
  sameSite,
  splitBudget,
} from './pages';

describe('homepageFor', () => {
  it('reduces any page to the site root, adding https when missing', () => {
    expect(homepageFor('https://www.Example.com/en/products?x=1#top')).toBe('https://www.example.com/');
    expect(homepageFor('example.com')).toBe('https://example.com/');
    expect(homepageFor('  http://example.co.uk/about ')).toBe('http://example.co.uk/');
  });

  it('refuses what is not a web address', () => {
    expect(homepageFor('')).toBeNull();
    expect(homepageFor('Tate and Lyle')).toBeNull();
    expect(homepageFor('localhost')).toBeNull();
    expect(homepageFor('ftp://example.com')).toBeNull();
    expect(homepageFor('mailto:info@example.com')).toBeNull();
  });
});

describe('sameSite', () => {
  it('treats www and other subdomains as the same site', () => {
    expect(sameSite('https://www.adm.com/', 'https://adm.com/en-us')).toBe(true);
    expect(sameSite('https://investors.adm.com/news', 'https://www.adm.com/')).toBe(true);
  });
  it('tells different sites apart', () => {
    expect(sameSite('https://www.adm.com/', 'https://www.admin.com/')).toBe(false);
    expect(sameSite('https://www.dsm-firmenich.com/', 'https://www.dsm.com/')).toBe(false);
  });
});

describe('guessCompanyName', () => {
  it('uses the declared site name', () => {
    expect(guessCompanyName({ title: tateAndLyle.title, siteName: tateAndLyle.siteName }, tateAndLyle.homepage)).toBe('Tate & Lyle');
  });
  it('takes the title part that matches the domain', () => {
    expect(guessCompanyName({ title: adm.title, siteName: null }, adm.homepage)).toBe('ADM');
    expect(guessCompanyName({ title: 'Home | Tate & Lyle', siteName: null }, 'https://www.tateandlyle.com/')).toBe('Tate & Lyle');
    expect(guessCompanyName({ title: 'Ginkgo Bioworks: The Organism Company', siteName: null }, 'https://www.ginkgobioworks.com/')).toBe(
      'Ginkgo Bioworks',
    );
  });
  it('falls back to the shortest title part, then the domain', () => {
    expect(guessCompanyName({ title: 'Precision fermentation for dairy — Perfect Day', siteName: null }, 'https://perfectday.com/')).toBe(
      'Perfect Day',
    );
    expect(guessCompanyName({ title: 'Welcome', siteName: null }, 'https://www.amyris.com/')).toBe('Amyris');
    expect(guessCompanyName({ title: null, siteName: 'Home' }, 'https://www.amyris.com/')).toBe('Amyris');
  });
});

describe('pickProfilePages', () => {
  it('picks products, about and technology pages from a real homepage (Tate & Lyle)', () => {
    const pages = pickProfilePages(tateAndLyle.homepage, tateAndLyle.links);
    expect(pages).toHaveLength(4);
    expect(pages[0]).toBe('https://www.tateandlyle.com/nutrition-centre/our-ingredients');
    expect(pages).toContain('https://www.tateandlyle.com/about-us');
    expect(pages.some((p) => /\/our-expertise\/.*solutions$/.test(p))).toBe(true);
    for (const p of pages) expect(p).not.toMatch(/careers|news|contact|search|investors/);
  });

  it('picks the products and about pages on ADM', () => {
    const pages = pickProfilePages(adm.homepage, adm.links);
    expect(pages[0]).toBe('https://www.adm.com/en-us/products-services');
    expect(pages).toContain('https://www.adm.com/en-us/about-adm');
  });

  it('skips other sites, the homepage, files, fragments and pages like Careers', () => {
    const pages = pickProfilePages('https://acme.bio/', [
      { text: 'Products', url: 'https://other.com/products' },
      { text: 'Home', url: 'https://acme.bio/' },
      { text: 'Our products', url: '#products' },
      { text: 'Brochure', url: '/products/brochure.pdf' },
      { text: 'Careers', url: '/careers' },
      { text: 'Press', url: '/news/products-launch' },
      { text: 'Our technology', url: '/platform' },
      { text: 'Products', url: '/products/' },
      { text: 'About us', url: '/about?ref=nav' },
    ]);
    expect(pages).toEqual(['https://acme.bio/products', 'https://acme.bio/about', 'https://acme.bio/platform']);
  });

  it('returns at most `max` pages', () => {
    const links = ['/products', '/ingredients', '/brands', '/portfolio', '/about', '/technology'].map((url) => ({ text: '', url }));
    expect(pickProfilePages('https://acme.bio/', links, 2)).toHaveLength(2);
  });
});

describe('pageLinks', () => {
  it('reads Jina link summaries in all their shapes plus markdown links', () => {
    const links = pageLinks('See [Products](https://a.com/products) and ![logo](https://a.com/logo.png)', [['About', 'https://a.com/about']]);
    expect(links).toEqual([
      { text: 'About', url: 'https://a.com/about' },
      { text: 'Products', url: 'https://a.com/products' },
    ]);
    expect(pageLinks('', { Team: 'https://a.com/team' })).toEqual([{ text: 'Team', url: 'https://a.com/team' }]);
    expect(pageLinks('', [{ text: 'Brands', url: 'https://a.com/brands' }])).toEqual([{ text: 'Brands', url: 'https://a.com/brands' }]);
  });
});

describe('splitBudget', () => {
  it('shares evenly and passes on what short pages leave', () => {
    expect(splitBudget([100, 10_000, 10_000], 3000)).toEqual([100, 1450, 1450]);
    expect(splitBudget([500, 600], 3000)).toEqual([500, 600]);
    expect(splitBudget([], 3000)).toEqual([]);
  });
});

describe('findDuplicateCompany', () => {
  const companies = [
    { id: 'a', name: 'ADM', name_normalized: 'adm', website: 'https://www.adm.com/' },
    { id: 'b', name: 'Tate & Lyle', name_normalized: 'tate & lyle', website: null },
  ];
  it('matches the same site or the same name', () => {
    expect(findDuplicateCompany(companies, 'https://adm.com/', null)?.id).toBe('a');
    expect(findDuplicateCompany(companies, 'https://www.tateandlyle.com/', 'tate & lyle')?.id).toBe('b');
    expect(findDuplicateCompany(companies, 'https://www.cargill.com/', 'cargill')).toBeNull();
  });
});
