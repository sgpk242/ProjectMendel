/**
 * Company newsrooms as feed sources. A followed newsroom is read through its
 * RSS / Atom feed when it has one (exact titles, links and dates, no Jina
 * call); otherwise the listing page is read with Jina Reader and its article
 * links are taken. Only posts not seen on an earlier read go into the feed.
 */

import { canonicalizeUrl } from '@/lib/url';

import { findPublishedDate, parseDateText } from './article-date';
import { searchJina } from './jina-search';
import { isListingPage } from './listing-page';

export type NewsroomPost = {
  url: string;
  title: string;
  publishedDate: string | null;
  summary: string | null;
};

/** The first read keeps only posts dated within this many days. */
export const FIRST_RUN_WINDOW_DAYS = 180;
/** Most post links remembered per newsroom. */
export const SEEN_URLS_CAP = 500;

/** Press-release wires a newsroom may link to for the full release. */
const WIRE_SITES = ['prnewswire.com', 'businesswire.com', 'globenewswire.com'];

const FETCH_TIMEOUT_MS = 15_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; MendelNewsroomReader/1.0)';

// ---------------------------------------------------------------- feeds ---

/**
 * Posts in an RSS 2.0 or Atom document, or null when `xml` isn't one.
 * Deliberately tolerant: CDATA, entities, and either `<link>` form.
 */
export function parseFeed(xml: string): NewsroomPost[] | null {
  const isRss = /<rss[\s>]|<rdf:RDF[\s>]/i.test(xml);
  const isAtom = /<feed[\s>][^]*?xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom/i.test(xml);
  if (!isRss && !isAtom) return null;

  const blocks = xml.match(isRss ? /<item[\s>][^]*?<\/item>/gi : /<entry[\s>][^]*?<\/entry>/gi) ?? [];
  const posts: NewsroomPost[] = [];
  for (const block of blocks) {
    const title = cleanText(tagText(block, 'title') ?? '');
    const url = isRss ? (tagText(block, 'link') ?? tagText(block, 'guid')) : atomLink(block);
    if (!title || !url || !/^https?:\/\//i.test(url.trim())) continue;
    const dateText =
      tagText(block, 'pubDate') ?? tagText(block, 'dc:date') ?? tagText(block, 'published') ?? tagText(block, 'updated');
    const summary = tagText(block, 'description') ?? tagText(block, 'summary') ?? tagText(block, 'content');
    posts.push({
      url: url.trim(),
      title,
      publishedDate: dateText ? feedDate(dateText) : null,
      summary: summary ? cleanText(summary).slice(0, 600) || null : null,
    });
  }
  return posts;
}

/** Feed URLs a page advertises with `<link rel="alternate" type="…rss|atom…">`. */
export function findFeedLinks(html: string, pageUrl: string): string[] {
  const links: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    if (!/\balternate\b/i.test(attrs.rel ?? '')) continue;
    if (!/application\/(rss|atom)\+xml/i.test(attrs.type ?? '')) continue;
    const href = resolve(decodeEntities(attrs.href ?? ''), pageUrl);
    if (href && !links.includes(href)) links.push(href);
  }
  return links;
}

/** Common feed locations to try when the page advertises none. */
export function feedCandidates(pageUrl: string): string[] {
  const url = new URL(pageUrl);
  const path = url.pathname.replace(/\/+$/, '');
  const paths = [`${path}/feed`, `${path}/rss`, `${path}/feed.xml`, `${path}/rss.xml`, '/feed', '/rss', '/feed.xml', '/news/feed'];
  return [...new Set(paths.map((p) => `${url.origin}${p}`))];
}

/**
 * The RSS / Atom feed for a newsroom page, or null when none is found: the
 * URL itself if it is a feed, then the feeds the page advertises, then the
 * usual locations. A candidate
 * counts only if it parses as a feed with at least one post.
 */
export async function discoverFeedUrl(pageUrl: string, fetchText: FetchText = fetchDirect): Promise<string | null> {
  const page = await fetchText(pageUrl).catch(() => null);
  // A feed URL pasted as the newsroom is its own feed.
  if (page && (parseFeed(page)?.length ?? 0) > 0) return pageUrl;
  const advertised = page ? findFeedLinks(page, pageUrl) : [];
  for (const candidate of [...advertised, ...feedCandidates(pageUrl)].slice(0, 10)) {
    const xml = await fetchText(candidate).catch(() => null);
    const posts = xml ? parseFeed(xml) : null;
    if (posts && posts.length > 0) return candidate;
  }
  return null;
}

// -------------------------------------------------------- listing pages ---

/** Link texts that say nothing about the post ("Read more"). */
const GENERIC_LINK_TEXT = /^(read( the)?( full)?( press release| story| article)?|read more|learn more|more|continue reading|view( more| details| release)?|details|see more|full story|open|download|→|»|>|\.\.\.)$/i;

/**
 * Article links on a newsroom listing page, from Jina Reader's markdown.
 * Kept: links on the newsroom's own site (or a press-release wire) that
 * aren't the listing itself, a listing or category page, a file, or a
 * site navigation link. A post's title is its link text, or the heading just
 * above a "Read more" link; its date is the URL's, else the nearest date
 * written beside the link.
 */
export function extractListingPosts(markdown: string, pageUrl: string): NewsroomPost[] {
  const page = new URL(pageUrl);
  const pageCanonical = safeCanonical(pageUrl);
  const lines = markdown.split('\n');
  const byUrl = new Map<string, NewsroomPost>();

  lines.forEach((line, index) => {
    for (const { text, href } of markdownLinks(line)) {
      const url = resolve(href, pageUrl);
      if (!url) continue;
      const canonical = safeCanonical(url);
      if (!canonical || canonical === pageCanonical) continue;
      if (!isPostLink(new URL(url), page)) continue;

      let title = cleanLinkText(text);
      if (!title || GENERIC_LINK_TEXT.test(title) || title.length < 12) {
        title = headingAbove(lines, index) ?? title;
      }
      if (!title || GENERIC_LINK_TEXT.test(title)) continue;

      const post: NewsroomPost = {
        url,
        title: stripDate(title),
        publishedDate: findPublishedDate({ url }) ?? dateNear(lines, index),
        summary: null,
      };
      const existing = byUrl.get(canonical);
      // The same post is often linked twice (title and "Read more"): keep the
      // longer title and any date either one has.
      if (!existing) byUrl.set(canonical, post);
      else {
        if (post.title.length > existing.title.length) existing.title = post.title;
        existing.publishedDate ??= post.publishedDate;
      }
    }
  });

  return [...byUrl.values()];
}

/** Read a newsroom listing page with Jina Reader and take its article links. */
export async function readListing(pageUrl: string): Promise<NewsroomPost[]> {
  const apiKey = process.env.JINA_API_KEY;
  if (!apiKey) throw new Error('JINA_API_KEY is not set');
  const res = await fetch(`https://r.jina.ai/${pageUrl}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Jina Reader request failed: ${res.status} ${res.statusText}`);
  const body = (await res.json()) as { code?: number; data?: { content?: string } };
  const content = body.data?.content ?? '';
  if (!content.trim()) throw new Error('Jina Reader returned no content for the newsroom page');
  return extractListingPosts(content, pageUrl);
}

/**
 * All posts currently on a newsroom: from its feed when it has one (falling
 * back to the page if the feed fails or is empty), else from the page.
 */
export async function readNewsroom(
  { pageUrl, feedUrl }: { pageUrl: string; feedUrl: string | null },
  deps: { fetchText?: FetchText; readPage?: (url: string) => Promise<NewsroomPost[]> } = {},
): Promise<NewsroomPost[]> {
  const fetchText = deps.fetchText ?? fetchDirect;
  const readPage = deps.readPage ?? readListing;
  if (feedUrl) {
    const xml = await fetchText(feedUrl).catch(() => null);
    const posts = xml ? parseFeed(xml) : null;
    if (posts && posts.length > 0) return posts;
  }
  return readPage(pageUrl);
}

// ------------------------------------------------------------ selection ---

/**
 * Which posts go into the feed, and what to remember as seen.
 *
 * First read (nothing seen yet): only posts dated within the last
 * FIRST_RUN_WINDOW_DAYS; undated ones can't be placed in time, so they're
 * left out. Later reads: any post not seen before, undated included (being
 * new on the page is the evidence it's recent), except one dated older than
 * the window. Every post on the page is remembered, newest read first,
 * capped at SEEN_URLS_CAP.
 */
export function selectNewPosts(
  posts: NewsroomPost[],
  seenUrls: string[],
  today: Date = new Date(),
): { posts: NewsroomPost[]; seenUrls: string[] } {
  const firstRun = seenUrls.length === 0;
  const seen = new Set(seenUrls);
  const cutoff = new Date(today.getTime() - FIRST_RUN_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);

  const kept: NewsroomPost[] = [];
  const current: string[] = [];
  for (const post of posts) {
    const canonical = safeCanonical(post.url);
    if (!canonical || current.includes(canonical)) continue;
    current.push(canonical);
    if (post.publishedDate && post.publishedDate < cutoff) continue;
    if (firstRun ? !post.publishedDate : seen.has(canonical)) continue;
    kept.push(post);
  }

  const nextSeen = [...new Set([...current, ...seenUrls])].slice(0, SEEN_URLS_CAP);
  return { posts: kept, seenUrls: nextSeen };
}

// --------------------------------------------------------- finding one ---

export type NewsroomCandidate = { url: string; title: string | null; via: 'website' | 'search' };

/** Paths companies usually keep their press page at. */
const NEWSROOM_PATHS = ['/news', '/newsroom', '/press', '/press-releases', '/news-releases', '/media', '/en/news', '/company/news'];

/**
 * Likely newsroom pages for a company: the usual paths on its website (those
 * that load), then one web search. Shown for confirmation, never followed
 * automatically.
 */
export async function findNewsroom(
  company: { name: string; website: string | null },
  deps: { probe?: (url: string) => Promise<string | null>; search?: (query: string) => Promise<{ url: string; title: string }[]> } = {},
): Promise<NewsroomCandidate[]> {
  const probe = deps.probe ?? probeDirect;
  const search = deps.search ?? searchForListings;
  const candidates: NewsroomCandidate[] = [];
  const add = (c: NewsroomCandidate) => {
    const canonical = safeCanonical(c.url);
    if (canonical && !candidates.some((x) => safeCanonical(x.url) === canonical)) candidates.push(c);
  };

  if (company.website) {
    let origin: string | null = null;
    try {
      origin = new URL(company.website).origin;
    } catch {
      origin = null;
    }
    if (origin) {
      const found = await Promise.all(NEWSROOM_PATHS.map((p) => probe(`${origin}${p}`).catch(() => null)));
      for (const url of found) if (url) add({ url, title: null, via: 'website' });
    }
  }

  const results = await search(`${company.name} newsroom press releases`).catch(() => []);
  for (const result of results) {
    const page = newsroomPageFor(result.url);
    if (page) add({ url: page, title: page === result.url ? result.title : null, via: 'search' });
  }

  return candidates.slice(0, 6);
}

/**
 * The newsroom page a search result points to: the result itself when it's
 * a listing page, else the article's parent path when that looks like a
 * press section (`/news/<slug>` → `/news`). Wires are never a newsroom.
 */
export function newsroomPageFor(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (onSite(parsed.hostname, WIRE_SITES)) return null;
  if (parsed.pathname.replace(/\/+$/, '') === '') return null;
  if (isListingPage(url)) return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  const segments = parsed.pathname.split('/').filter(Boolean);
  for (let i = segments.length - 1; i >= 1; i--) {
    const parent = `${parsed.origin}/${segments.slice(0, i).join('/')}`;
    if (isListingPage(parent)) return parent;
  }
  return null;
}

// ------------------------------------------------------------- helpers ---

export type FetchText = (url: string) => Promise<string>;

/** Plain GET of a public page or feed (no Jina), with a timeout. */
async function fetchDirect(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/rss+xml, application/atom+xml, text/xml, text/html;q=0.9, */*;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.text();
}

/** The final URL of a page that loads, or null. */
async function probeDirect(url: string): Promise<string | null> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  await res.body?.cancel();
  return res.ok ? res.url || url : null;
}

async function searchForListings(query: string): Promise<{ url: string; title: string }[]> {
  const { results } = await searchJina(query, { requireDate: false, keepListingPages: true });
  return results.map((r) => ({ url: r.url, title: r.title }));
}

/** `[text](href)` links in a markdown line, including linked images' targets. */
function markdownLinks(line: string): { text: string; href: string }[] {
  const links: { text: string; href: string }[] = [];
  // Text may hold one level of nested brackets, e.g. [![logo](img) Title](href).
  const re = /(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m[1] === '!') continue; // an image, not a link
    links.push({ text: m[2], href: m[3] });
  }
  return links;
}

/** Path segments of site navigation, never a post. */
const NAV_SEGMENTS = new Set([
  'about', 'about-us', 'contact', 'contact-us', 'careers', 'jobs', 'privacy', 'privacy-policy', 'terms',
  'terms-of-use', 'cookie-policy', 'cookies', 'legal', 'login', 'sign-in', 'signup', 'subscribe', 'sitemap',
  'investors', 'team', 'leadership', 'products', 'solutions', 'technology', 'sustainability', 'faq',
]);

function isPostLink(url: URL, page: URL): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (!sameSite(host, page.hostname.toLowerCase()) && !onSite(host, WIRE_SITES)) return false;
  if (/\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|pptx?|mp4|mp3)$/i.test(url.pathname)) return false;
  if (isListingPage(url.toString())) return false;

  const segments = url.pathname.toLowerCase().split('/').filter(Boolean);
  if (segments.length === 0) return false;
  const last = segments.at(-1)!.replace(/\.(html?|php|aspx?)$/, '');
  if (NAV_SEGMENTS.has(last)) return false;

  // A post is filed under the newsroom's own path, or has a slug or id.
  const pagePath = page.pathname.replace(/\/+$/, '').toLowerCase();
  const underNewsroom = pagePath !== '' && url.pathname.toLowerCase().startsWith(`${pagePath}/`);
  const slugLike = last.split(/[-_]/).filter(Boolean).length >= 3 || /\d{3,}/.test(last);
  return underNewsroom || slugLike;
}

/** Same registrable domain, roughly: the last two labels (three under a two-letter ccTLD's co/com/ac…). */
function sameSite(a: string, b: string): boolean {
  return siteOf(a) === siteOf(b);
}

function siteOf(host: string): string {
  const labels = host.replace(/^www\./, '').split('.');
  const takeThree = labels.length >= 3 && labels.at(-1)!.length === 2 && /^(co|com|ac|org|net|gov|ne|or)$/.test(labels.at(-2)!);
  return labels.slice(takeThree ? -3 : -2).join('.');
}

function onSite(host: string, sites: string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, '');
  return sites.some((s) => h === s || h.endsWith(`.${s}`));
}

/** The nearest heading-like line within the three lines above `index`. */
function headingAbove(lines: string[], index: number): string | null {
  for (let i = index - 1; i >= Math.max(0, index - 3); i--) {
    const text = cleanLinkText(lines[i]);
    if (text && text.length >= 12 && !parseDateOnly(text)) return text;
  }
  return null;
}

/** The nearest date: on the link's line, then up to three lines above, then two below. */
function dateNear(lines: string[], index: number): string | null {
  const order = [index, index - 1, index - 2, index - 3, index + 1, index + 2];
  for (const i of order) {
    if (i < 0 || i >= lines.length) continue;
    // Look only at text, not inside URLs (which carry other posts' dates).
    const date = parseDateText(lines[i].replace(/\]\([^)]*\)/g, ']'));
    if (date) return date;
  }
  return null;
}

function parseDateOnly(text: string): boolean {
  const date = parseDateText(text);
  return Boolean(date) && text.replace(/[\d\s,./-]|\b[a-z]{3,9}\.?\b/gi, '').length === 0;
}

function cleanLinkText(text: string): string {
  return cleanText(
    text
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // nested links
      .replace(/^#+\s*/, '')
      .replace(/[*_`]+/g, ''),
  );
}

/** Drop a trailing or leading date from a title ("Title Dec 2, 2026"). */
function stripDate(title: string): string {
  const date = parseDateText(title);
  if (!date) return title;
  const stripped = title
    .replace(/\s*[|·•–—-]?\s*\b(?:\d{1,2}\s+)?[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\s*$/, '')
    .replace(/^\s*(?:\d{1,2}\s+)?[A-Za-z]{3,9}\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?\d{4}\s*[|·•–—-]?\s*/, '')
    .replace(/\s*\b\d{4}-\d{2}-\d{2}\s*$/, '')
    .trim();
  return stripped.length >= 12 ? stripped : title;
}

function tagText(block: string, tag: string): string | null {
  const escaped = tag.replace(':', '\\:');
  const m = new RegExp(`<${escaped}(?:\\s[^>]*)?>([^]*?)</${escaped}>`, 'i').exec(block);
  if (!m) return null;
  const inner = m[1].replace(/^\s*<!\[CDATA\[([^]*?)\]\]>\s*$/, '$1').trim();
  return inner ? decodeEntities(inner) : null;
}

function atomLink(block: string): string | null {
  let fallback: string | null = null;
  for (const tag of block.match(/<link\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    if (!attrs.href) continue;
    if (!attrs.rel || attrs.rel === 'alternate') return decodeEntities(attrs.href);
    fallback ??= decodeEntities(attrs.href);
  }
  return fallback;
}

function attributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  }
  return attrs;
}

/** RFC 822 (RSS) or ISO 8601 (Atom) date as YYYY-MM-DD. */
function feedDate(text: string): string | null {
  const iso = /^\s*(\d{4}-\d{2}-\d{2})/.exec(text);
  if (iso) return parseDateText(iso[1]);
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) return parseDateText(new Date(parsed).toISOString().slice(0, 10));
  return parseDateText(text);
}

function cleanText(text: string): string {
  return decodeEntities(text.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function resolve(href: string, base: string): string | null {
  if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) return null;
  try {
    const url = new URL(href, base);
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function safeCanonical(url: string): string | null {
  try {
    return canonicalizeUrl(url);
  } catch {
    return null;
  }
}
