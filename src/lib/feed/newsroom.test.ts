import { describe, expect, it, vi } from 'vitest';

import {
  discoverFeedUrl,
  extractListingPosts,
  feedCandidates,
  findFeedLinks,
  findNewsroom,
  newsroomPageFor,
  parseFeed,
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
    const posts = await readNewsroom(
      { pageUrl: 'https://acme.com/news', feedUrl: 'https://acme.com/news/rss' },
      { fetchText: async () => RSS, readPage },
    );
    expect(posts).toHaveLength(1);
    expect(readPage).not.toHaveBeenCalled();
  });

  it('falls back to the page when the feed fails', async () => {
    const pagePosts = [{ url: 'https://acme.com/news/x-y-z', title: 'T', publishedDate: null, summary: null }];
    const posts = await readNewsroom(
      { pageUrl: 'https://acme.com/news', feedUrl: 'https://acme.com/news/rss' },
      { fetchText: async () => Promise.reject(new Error('500')), readPage: async () => pagePosts },
    );
    expect(posts).toBe(pagePosts);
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
