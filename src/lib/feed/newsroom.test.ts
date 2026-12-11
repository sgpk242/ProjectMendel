import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  analyzeListing,
  describeEmptyListing,
  discoverFeedUrl,
  extractListingPosts,
  feedCandidates,
  linksSummaryMarkdown,
  numericDateOrder,
  parseNumericDate,
  findFeedLinks,
  findNewsroom,
  isSiteRoot,
  newsroomPageFor,
  redirectsToHomepage,
  parseFeed,
  readListing,
  readNewsroom,
  selectNewPosts,
  SEEN_URLS_CAP,
  type NewsroomPost,
} from './newsroom';

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Acme News</title>
<item>
  <title><![CDATA[Acme &amp; Brightseed partner on fermented fibre]]></title>
  <link>https://acme.com/news/acme-brightseed-partner</link>
  <pubDate>Tue, 02 Dec 2025 10:00:00 GMT</pubDate>
  <description>&lt;p&gt;Acme today announced a supply deal.&lt;/p&gt;</description>
</item>
<item>
  <title>No link item</title>
</item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Acme</title>
<entry>
  <title>Acme opens 200 m3 plant</title>
  <link rel="alternate" href="https://acme.com/press/acme-opens-plant"/>
  <link rel="enclosure" href="https://acme.com/img.jpg"/>
  <published>2025-11-20T08:00:00Z</published>
  <summary>New capacity in Iowa.</summary>
</entry>
</feed>`;

describe('parseFeed', () => {
  it('reads RSS items, decoding CDATA and entities and skipping items without a link', () => {
    expect(parseFeed(RSS)).toEqual([
      {
        url: 'https://acme.com/news/acme-brightseed-partner',
        title: 'Acme & Brightseed partner on fermented fibre',
        publishedDate: '2025-12-02',
        summary: 'Acme today announced a supply deal.',
      },
    ]);
  });

  it('reads Atom entries, preferring the alternate link', () => {
    expect(parseFeed(ATOM)).toEqual([
      {
        url: 'https://acme.com/press/acme-opens-plant',
        title: 'Acme opens 200 m3 plant',
        publishedDate: '2025-11-20',
        summary: 'New capacity in Iowa.',
      },
    ]);
  });

  it('returns null for an HTML page', () => {
    expect(parseFeed('<html><head><title>News</title></head><body></body></html>')).toBeNull();
  });
});

describe('findFeedLinks / feedCandidates', () => {
  it('finds advertised RSS and Atom feeds, resolving relative hrefs', () => {
    const html = `<head>
      <link rel="stylesheet" href="/a.css">
      <link type="application/rss+xml" rel="alternate" href="/news/feed/?x=1&amp;y=2">
      <link rel="alternate" type="application/atom+xml" href="https://acme.com/atom.xml">
    </head>`;
    expect(findFeedLinks(html, 'https://acme.com/news')).toEqual([
      'https://acme.com/news/feed/?x=1&y=2',
      'https://acme.com/atom.xml',
    ]);
  });

  it('tries feeds under the newsroom path before the site root', () => {
    expect(feedCandidates('https://acme.com/news/')).toEqual([
      'https://acme.com/news/feed',
      'https://acme.com/news/rss',
      'https://acme.com/news/feed.xml',
      'https://acme.com/news/rss.xml',
      'https://acme.com/feed',
      'https://acme.com/rss',
      'https://acme.com/feed.xml',
    ]);
  });
});

describe('discoverFeedUrl', () => {
  it('uses an advertised feed when it parses', async () => {
    const pages: Record<string, string> = {
      'https://acme.com/news': '<link rel="alternate" type="application/rss+xml" href="/news/rss">',
      'https://acme.com/news/rss': RSS,
    };
    const fetchText = vi.fn(async (url: string) => {
      if (url in pages) return pages[url];
      throw new Error('404');
    });
    expect(await discoverFeedUrl('https://acme.com/news', fetchText)).toBe('https://acme.com/news/rss');
  });

  it('accepts a feed URL pasted as the newsroom', async () => {
    expect(await discoverFeedUrl('https://acme.com/feed', async () => ATOM)).toBe('https://acme.com/feed');
  });

  it('returns null when nothing parses', async () => {
    const fetchText = async (url: string) => (url === 'https://acme.com/news' ? '<html></html>' : Promise.reject(new Error('404')));
    expect(await discoverFeedUrl('https://acme.com/news', fetchText)).toBeNull();
  });
});

describe('extractListingPosts', () => {
  const page = 'https://www.acme.com/news';

  it('takes article links with their titles and nearby dates, dropping navigation and other sites', () => {
    const markdown = [
      '[Home](https://www.acme.com/) [About](https://www.acme.com/about-us) [Careers](/careers)',
      '[News](https://www.acme.com/news) [Press releases](/news/press-releases)',
      '',
      'December 3, 2025',
      '### [Acme and Givaudan sign multi-year offtake for vanillin](/news/acme-givaudan-offtake)',
      '',
      '### Acme raises $40M Series C to scale precision fermentation',
      'Nov 12, 2025',
      '[Read more](https://www.acme.com/news/2025/11/12/series-c)',
      '',
      '[Acme at IFT 2025](https://acme.com/events/ift-2025-booth) · July 14, 2025',
      '[Full release on Business Wire](https://www.businesswire.com/news/home/20251001005123/en/acme-launch)',
      '[Partner site story about something long](https://other.com/acme-partners-with-other)',
      '[Brochure](/files/acme-brochure-2025.pdf)',
      '![logo](https://www.acme.com/logo.png)',
      '[Privacy policy](/privacy-policy)',
    ].join('\n');

    const posts = extractListingPosts(markdown, page);
    expect(posts).toEqual([
      {
        url: 'https://www.acme.com/news/acme-givaudan-offtake',
        title: 'Acme and Givaudan sign multi-year offtake for vanillin',
        publishedDate: '2025-12-03',
        summary: null,
      },
      {
        url: 'https://www.acme.com/news/2025/11/12/series-c',
        title: 'Acme raises $40M Series C to scale precision fermentation',
        publishedDate: '2025-11-12',
        summary: null,
      },
      {
        url: 'https://acme.com/events/ift-2025-booth',
        title: 'Acme at IFT 2025',
        publishedDate: '2025-07-14',
        summary: null,
      },
      {
        url: 'https://www.businesswire.com/news/home/20251001005123/en/acme-launch',
        title: 'Full release on Business Wire',
        publishedDate: '2025-10-01',
        summary: null,
      },
    ]);
  });

  it('merges a title link and its "Read more" link into one post', () => {
    const markdown = [
      '[Acme launches sweet protein brand Sweelo](/news/acme-launches-sweelo)',
      'March 2, 2026 — Acme today launched…',
      '[Read more](/news/acme-launches-sweelo/)',
    ].join('\n');
    expect(extractListingPosts(markdown, page)).toEqual([
      {
        url: 'https://www.acme.com/news/acme-launches-sweelo',
        title: 'Acme launches sweet protein brand Sweelo',
        publishedDate: '2026-03-02',
        summary: null,
      },
    ]);
  });

  it('strips a date folded into a card title', () => {
    const markdown = '[Acme opens a demonstration plant in Leiden December 1, 2025](/news/acme-opens-demo-plant)';
    expect(extractListingPosts(markdown, page)[0]).toMatchObject({
      title: 'Acme opens a demonstration plant in Leiden',
      publishedDate: '2025-12-01',
    });
  });
});

describe('readNewsroom', () => {
  it('uses the feed when it has posts, without reading the page', async () => {
    const readPage = vi.fn();
    const read = await readNewsroom(
      { pageUrl: 'https://acme.com/news', feedUrl: 'https://acme.com/news/rss' },
      { fetchText: async () => RSS, readPage },
    );
    expect(read.posts).toHaveLength(1);
    expect(read.note).toBeNull();
    expect(readPage).not.toHaveBeenCalled();
  });

  it('falls back to the page when the feed fails', async () => {
    const pageRead = { posts: [{ url: 'https://acme.com/news/x-y-z', title: 'T', publishedDate: null, summary: null }], note: null };
    const read = await readNewsroom(
      { pageUrl: 'https://acme.com/news', feedUrl: 'https://acme.com/news/rss' },
      { fetchText: async () => Promise.reject(new Error('500')), readPage: async () => pageRead },
    );
    expect(read).toBe(pageRead);
  });
});

describe('selectNewPosts', () => {
  const today = new Date('2026-12-11T12:00:00Z');
  const post = (slug: string, publishedDate: string | null): NewsroomPost => ({
    url: `https://acme.com/news/${slug}`,
    title: slug,
    publishedDate,
    summary: null,
  });

  it('first read: keeps only posts dated in the last 180 days, and remembers every post', () => {
    const posts = [post('recent', '2026-12-01'), post('edge', '2026-06-14'), post('old', '2026-06-13'), post('undated', null)];
    const { posts: kept, seenUrls } = selectNewPosts(posts, [], today);
    expect(kept.map((p) => p.title)).toEqual(['recent', 'edge']);
    expect(seenUrls).toEqual([
      'https://acme.com/news/recent',
      'https://acme.com/news/edge',
      'https://acme.com/news/old',
      'https://acme.com/news/undated',
    ]);
  });

  it('later reads: keeps unseen posts, undated included, but never one older than the window', () => {
    const seen = ['https://acme.com/news/recent'];
    const posts = [post('recent', '2026-12-01'), post('new-undated', null), post('new-dated', '2026-12-10'), post('resurfaced-old', '2025-01-01')];
    const { posts: kept, seenUrls } = selectNewPosts(posts, seen, today);
    expect(kept.map((p) => p.title)).toEqual(['new-undated', 'new-dated']);
    expect(seenUrls[0]).toBe('https://acme.com/news/recent');
    expect(seenUrls).toHaveLength(4);
  });

  it('matches seen posts on the canonical URL (tracking params, trailing slash, www)', () => {
    const { posts: kept } = selectNewPosts(
      [{ ...post('a-b-c', '2026-12-01'), url: 'https://www.acme.com/news/a-b-c/?utm_source=x' }],
      ['https://acme.com/news/a-b-c'],
      today,
    );
    expect(kept).toEqual([]);
  });

  it(`caps what it remembers at ${SEEN_URLS_CAP}, newest read first`, () => {
    const old = Array.from({ length: SEEN_URLS_CAP }, (_, i) => `https://acme.com/news/old-${i}`);
    const { seenUrls } = selectNewPosts([post('fresh-one', '2026-12-10')], old, today);
    expect(seenUrls).toHaveLength(SEEN_URLS_CAP);
    expect(seenUrls[0]).toBe('https://acme.com/news/fresh-one');
  });
});

describe('newsroomPageFor', () => {
  it('keeps a listing page and climbs from an article to its press section', () => {
    expect(newsroomPageFor('https://acme.com/newsroom/')).toBe('https://acme.com/newsroom');
    expect(newsroomPageFor('https://acme.com/en/press-releases/acme-launches-x')).toBe('https://acme.com/en/press-releases');
  });

  it('never picks a wire or a homepage', () => {
    expect(newsroomPageFor('https://www.prnewswire.com/news-releases/acme-301.html')).toBeNull();
    expect(newsroomPageFor('https://acme.com/')).toBeNull();
    expect(newsroomPageFor('https://acme.com/products/sweelo')).toBeNull();
  });
});

describe('findNewsroom', () => {
  it('probes the usual paths on the website, then adds search results, without duplicates', async () => {
    const probe = vi.fn(async (url: string) => (url.endsWith('/news') ? 'https://acme.com/news/' : null));
    const search = vi.fn(async () => [
      { url: 'https://acme.com/news/acme-raises-series-c', title: 'Acme raises' },
      { url: 'https://acme.com/media', title: 'Media | Acme' },
    ]);
    const candidates = await findNewsroom({ name: 'Acme', website: 'https://acme.com' }, { probe, search });
    expect(search).toHaveBeenCalledWith('Acme newsroom press releases');
    expect(candidates).toEqual([
      { url: 'https://acme.com/news/', title: null, via: 'website' },
      { url: 'https://acme.com/media', title: 'Media | Acme', via: 'search' },
    ]);
  });

  it('searches only when there is no website', async () => {
    const probe = vi.fn();
    await findNewsroom({ name: 'Acme', website: null }, { probe, search: async () => [] });
    expect(probe).not.toHaveBeenCalled();
  });
});

describe('card layouts (one link spanning several lines)', () => {
  const today = new Date('2026-12-11T12:00:00Z');

  it('reads cards with a "08 October 2026" date line (Tate & Lyle style)', () => {
    const markdown = [
      '[Home](https://www.tateandlyle.com/) [News](https://www.tateandlyle.com/news)',
      '',
      '[![Image 3: Fibre](https://www.tateandlyle.com/sites/default/files/fibre.jpg)',
      '',
      '### Tate & Lyle expands fibre capacity in Europe',
      '',
      '08 October 2026',
      '',
      'Investment doubles soluble fibre output.](https://www.tateandlyle.com/news/tate-lyle-expands-fibre-capacity-europe)',
      '',
      '[',
      '#### Half year results 2026',
      '',
      '12 November 2026',
      '](https://www.tateandlyle.com/news/half-year-results-2026)',
    ].join('\n');
    const { posts } = analyzeListing(markdown, 'https://www.tateandlyle.com/news', today);
    expect(posts).toEqual([
      {
        url: 'https://www.tateandlyle.com/news/tate-lyle-expands-fibre-capacity-europe',
        title: 'Tate & Lyle expands fibre capacity in Europe',
        publishedDate: '2026-10-08',
        summary: null,
      },
      {
        url: 'https://www.tateandlyle.com/news/half-year-results-2026',
        title: 'Half year results 2026',
        publishedDate: '2026-11-12',
        summary: null,
      },
    ]);
  });

  it('reads "12/10/2026" dates month-first on a US site (ADM style)', () => {
    const markdown = [
      '12/10/2026',
      '',
      '[ADM Announces Expansion of Its Decatur Biosolutions Plant](https://www.adm.com/en-us/news/news-releases/2026/12/adm-announces-expansion-decatur-biosolutions/)',
      '',
      '11/24/2026',
      '',
      '[ADM and Partner Sign Offtake for Fermented Protein](https://www.adm.com/en-us/news/news-releases/2026/11/adm-partner-offtake/)',
    ].join('\n');
    const { posts } = analyzeListing(markdown, 'https://www.adm.com/en-us/news/news-releases/', today);
    expect(posts.map((p) => [p.title, p.publishedDate])).toEqual([
      ['ADM Announces Expansion of Its Decatur Biosolutions Plant', '2026-12-10'],
      ['ADM and Partner Sign Offtake for Fermented Protein', '2026-11-24'],
    ]);
  });

  it('finds links from Jina\'s links summary when the page text dropped them', () => {
    const summary = linksSummaryMarkdown({
      'Tate & Lyle completes acquisition of CP Kelco': 'https://www.tateandlyle.com/news/tate-lyle-completes-acquisition-cp-kelco',
      Careers: 'https://www.tateandlyle.com/careers',
    });
    const { posts } = analyzeListing(`Latest news\n\n${summary}`, 'https://www.tateandlyle.com/news', today);
    expect(posts.map((p) => p.title)).toEqual(['Tate & Lyle completes acquisition of CP Kelco']);
  });

  it('explains an empty read', () => {
    const { posts, stats } = analyzeListing(
      '[Cookie settings](https://onetrust.com/x) [Home](https://adm.com/) [Search](https://adm.com/search?q=)',
      'https://www.adm.com/en-us/news/',
      today,
    );
    expect(posts).toEqual([]);
    expect(describeEmptyListing(stats)).toBe('the page had 3 links: 1 to other sites, 2 navigation, listing pages or files');
    expect(describeEmptyListing({ links: 0, otherSite: 0, notPosts: 0 })).toMatch(/^the page came back with no links/);
  });
});

describe('numeric dates', () => {
  const today = new Date('2026-12-11T12:00:00Z');

  it('reads a page as day-first only when it shows a day over 12 first', () => {
    expect(numericDateOrder('12/10/2026 and 11/24/2026')).toBe('mdy');
    expect(numericDateOrder('25/09/2026 and 08/10/2026')).toBe('dmy');
    expect(numericDateOrder('12/10/2026')).toBe('mdy');
  });

  it('parses in the page order, switching when that reading is in the future', () => {
    expect(parseNumericDate('Posted 12/10/2026', 'mdy', today)).toBe('2026-12-10');
    expect(parseNumericDate('08/10/2026', 'dmy', today)).toBe('2026-10-08');
    // Month-first would be Dec 5, 2026: in the future on Nov 1, so day-first (May 12).
    expect(parseNumericDate('12/05/2026', 'mdy', new Date('2026-11-01T00:00:00Z'))).toBe('2026-05-12');
    expect(parseNumericDate('no date here', 'mdy', today)).toBeNull();
  });
});

// Real newsroom pages as Jina Reader returned them (markdown + links summary), 2026-12-11.
function fixture(name: string): string {
  const dir = join(__dirname, '__fixtures__');
  const markdown = readFileSync(join(dir, `${name}.jina.md`), 'utf8');
  const links = JSON.parse(readFileSync(join(dir, `${name}.links.json`), 'utf8')) as unknown;
  return `${markdown}\n\n${linksSummaryMarkdown(links)}`;
}

describe('real newsroom pages', () => {
  const today = new Date('2026-12-11T12:00:00Z');

  it('Tate & Lyle: reads overlay cards (empty link, then icon, title and date below)', () => {
    const { posts } = analyzeListing(fixture('tateandlyle-articles-all'), 'https://www.tateandlyle.com/articles/all', today);
    expect(posts.map((p) => [p.publishedDate, p.title])).toEqual([
      ['2026-12-02', 'Tate & Lyle’s Customer Innovation and Collaboration Centre in Shanghai has been recognised by Shanghai’s mayor'],
      ['2026-11-17', 'Circularity in action'],
      ['2026-11-11', 'Helping pladis develop an ‘NPD first’ for McVitie’s Penguin'],
      // The slug's "30 September 2026" is the period reported on, not the publish date.
      ['2026-11-05', 'Tate & Lyle PLC: Results for the six months to 30 September 2026'],
      ['2026-10-28', 'Meet Tate & Lyle at Gulfood Manufacturing 2026'],
    ]);
    expect(posts.every((p) => p.url.startsWith('https://www.tateandlyle.com/news/'))).toBe(true);
  });

  it('ADM investors: dates above each title, no listing or site-machinery links', () => {
    const { posts } = analyzeListing(fixture('adm-investors-news'), 'https://investors.adm.com/news', today);
    expect(posts.length).toBeGreaterThanOrEqual(25);
    expect(posts.every((p) => p.publishedDate && p.url.includes('/news/news-details/'))).toBe(true);
    expect(posts[0]).toMatchObject({
      title: 'ADM Invests in Expanded Heidelberg Flavor Creation Laboratory to Accelerate Beverage and Food Development Across EMEA',
      publishedDate: '2026-11-23',
    });
    // A date the title leads into stays in the title, and isn't the publish date.
    expect(posts.find((p) => p.title.startsWith('ADM to Release Third Quarter'))).toMatchObject({
      title: 'ADM to Release Third Quarter Financial Results on November 3, 2026',
      publishedDate: '2026-10-06',
    });
  });
});

describe('newsrooms that load their list with JavaScript', () => {
  const today = new Date('2026-12-11T12:00:00Z');
  const jina = (name: string) => {
    const dir = join(__dirname, '__fixtures__');
    return {
      code: 200,
      data: {
        content: readFileSync(join(dir, `${name}.jina.md`), 'utf8'),
        links: JSON.parse(readFileSync(join(dir, `${name}.links.json`), 'utf8')) as unknown,
      },
    };
  };

  it('a read taken before the list loaded yields no posts (menu links are not posts)', () => {
    const { posts } = analyzeListing(fixture('adm-investors-news-unloaded'), 'https://investors.adm.com/news/', today);
    expect(posts).toEqual([]);
  });

  it('reads again, waiting and skipping the cache, when the first read has no dated posts', async () => {
    vi.stubEnv('JINA_API_KEY', 'test-key');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(jina('adm-investors-news-unloaded'))))
      .mockResolvedValueOnce(new Response(JSON.stringify(jina('adm-investors-news'))));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { posts, note } = await readListing('https://investors.adm.com/news/', today);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[0][1].headers['X-No-Cache']).toBeUndefined();
      expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ 'X-No-Cache': 'true', 'X-Timeout': '30' });
      expect(posts.length).toBeGreaterThanOrEqual(25);
      expect(note).toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('reads once when the first read has dated posts', async () => {
    vi.stubEnv('JINA_API_KEY', 'test-key');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(jina('adm-investors-news'))));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await readListing('https://investors.adm.com/news', today);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

describe('homepage redirects', () => {
  it('recognises a site root, with or without a locale', () => {
    expect(isSiteRoot('https://www.tateandlyle.com/')).toBe(true);
    expect(isSiteRoot('https://www.adm.com/en-us/')).toBe(true);
    expect(isSiteRoot('https://www.adm.com/en-us/news/')).toBe(false);
  });

  it('flags a newsroom address that lands on the home page', async () => {
    expect(await redirectsToHomepage('https://www.tateandlyle.com/news', async () => 'https://www.tateandlyle.com/')).toBe(true);
    expect(await redirectsToHomepage('https://www.tateandlyle.com/articles/all', async (u) => u)).toBe(false);
    // Unreachable directly: let the read decide.
    expect(await redirectsToHomepage('https://investors.adm.com/news', async () => null)).toBe(false);
  });

  it('Find skips usual paths that redirect to the home page', async () => {
    const found = await findNewsroom(
      { name: 'Tate & Lyle', website: 'https://www.tateandlyle.com' },
      { probe: async () => 'https://www.tateandlyle.com/', search: async () => [] },
    );
    expect(found).toEqual([]);
  });
});
