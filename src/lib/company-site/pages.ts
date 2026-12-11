/**
 * Pure helpers for building a company profile from its website: the
 * homepage for a pasted URL, whether two URLs are the same site, a name for
 * the company from its homepage title, and which of the site's pages to
 * read (About, Products, Technology, …).
 */

export type PageLink = { text: string; url: string };

/** The site's homepage (`https://host/`) for a pasted URL, or null if it isn't a web address. */
export function homepageFor(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null; // e.g. mailto:info@example.com read as a login
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return null;
  return `${url.protocol}//${url.hostname.toLowerCase()}${url.port ? `:${url.port}` : ''}/`;
}

/** Hostname without a leading `www.`, lowercased; null for an unparsable URL. */
export function siteKey(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\d?\./, '');
  } catch {
    return null;
  }
}

/** Same site: the same host, or one a subdomain of the other (`www.`, `en.`, `investors.`). */
export function sameSite(a: string, b: string): boolean {
  const x = siteKey(a);
  const y = siteKey(b);
  if (!x || !y) return false;
  return x === y || x.endsWith(`.${y}`) || y.endsWith(`.${x}`);
}

const squashed = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Title pieces that are about the page, not the company. */
const GENERIC_TITLE = /^(home|homepage|home page|welcome|official (web)?site|start|startseite|accueil|inicio)$/i;

/**
 * A company name from its homepage: the site name the page declares, else
 * the part of its `<title>` that matches the domain ("Home | Tate & Lyle" on
 * tateandlyle.com → "Tate & Lyle"), else the shortest non-generic part,
 * else the domain's first label, capitalized.
 */
export function guessCompanyName(page: { title: string | null; siteName?: string | null }, homepage: string): string {
  const key = siteKey(homepage) ?? '';
  const label = key.split('.')[0] ?? key;
  const siteName = page.siteName?.trim();
  if (siteName && siteName.length >= 2 && siteName.length <= 60 && !GENERIC_TITLE.test(siteName)) return siteName;

  const pieces = (page.title ?? '')
    .split(/\s*[|–—·•]\s*|\s+[-:]\s+|:\s+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 2 && p.length <= 60 && !GENERIC_TITLE.test(p));
  const domainMatch = pieces.find((p) => {
    const s = squashed(p);
    return s.length >= 3 && (label.includes(s) || s.includes(squashed(label)));
  });
  if (domainMatch) return domainMatch;
  if (pieces.length > 0) return [...pieces].sort((a, b) => a.length - b.length)[0];
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : key;
}

// ---------------------------------------------------------------- pages ---

type Category = 'products' | 'about' | 'technology';

/** What each kind of page is called, in its path or its link text. */
const CATEGORY_PATTERNS: Record<Category, RegExp> = {
  products: /\b(products?|portfolio|ingredients?|solutions?|brands?|offerings?|what[- ]we[- ](make|offer)|our[- ]products)\b/i,
  about: /\b(about([- ]us)?|who[- ]we[- ]are|what[- ]we[- ]do|our[- ](company|story)|company|overview|at[- ]a[- ]glance)\b/i,
  technology: /\b(pipeline|technology|technologies|platform|science|innovation|r[- ]?&[- ]?d|research)\b/i,
};

/** A path segment that names a whole product list. */
const LISTING_SEGMENT = /^(our-)?(products|ingredients|portfolio|brands|solutions|products-(and-)?services)$/i;

/** Pages that never describe the company or its products. */
const SKIP_PATH =
  /(^|\/)(careers?|jobs?|news(room)?|press(-releases?)?|blogs?|media|events?|webinars?|contact(-us)?|privacy|terms|legal|imprint|impressum|cookies?|log-?in|sign-?in|register|investors?|ir|sustainability-report|search|sitemap|tags?|category|author|downloads?|faq|support|locations?)(\/|$)/i;
const SKIP_FILE = /\.(pdf|jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|pptx?|mp4|mov)$/i;

/**
 * Up to `max` of the site's own pages worth reading for a profile, chosen
 * from the homepage's links by their path and link text: the best Products
 * page, the best About page and the best Technology / Pipeline page, then
 * further Products pages, then the next best of any kind. Shallow paths and matches in the path beat
 * matches in the link text alone. Other sites, the homepage itself, files
 * and pages such as Careers, News and Contact are left out.
 */
export function pickProfilePages(homepage: string, links: PageLink[], max = 4): string[] {
  const home = canonicalPage(homepage);
  const scored = new Map<string, { url: string; category: Category; score: number }>();

  for (const link of links) {
    const url = canonicalPage(link.url, homepage);
    if (!url || url === home || !sameSite(url, homepage)) continue;
    const path = new URL(url).pathname;
    const segments = path.split('/').filter(Boolean);
    if (segments.length === 0 || segments.length > 3 || SKIP_PATH.test(path) || SKIP_FILE.test(path)) continue;
    const pathWords = segments.join(' ').replace(/[-_]+/g, ' ');
    const text = link.text
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    for (const category of ['products', 'about', 'technology'] as const) {
      const pattern = CATEGORY_PATTERNS[category];
      const inPath = pattern.test(pathWords);
      const inText = text.length <= 40 && pattern.test(text);
      if (!inPath && !inText) continue;
      // A page that is the list itself (/products, /our-ingredients) beats one area of it.
      const listing = category === 'products' && segments.some((seg) => LISTING_SEGMENT.test(seg));
      const score = (inPath ? 10 : 0) + (inText ? 4 : 0) + (listing ? 3 : 0) - segments.length * 2;
      const current = scored.get(url);
      if (!current || score > current.score) scored.set(url, { url, category, score });
      break;
    }
  }

  const ranked = [...scored.values()].sort((a, b) => b.score - a.score || a.url.length - b.url.length);
  const picked: string[] = [];
  for (const category of ['products', 'about', 'technology'] as const) {
    const best = ranked.find((r) => r.category === category);
    if (best && picked.length < max) picked.push(best.url);
  }
  // Then more product pages, then anything else.
  for (const r of [...ranked.filter((x) => x.category === 'products'), ...ranked]) {
    if (picked.length >= max) break;
    if (!picked.includes(r.url)) picked.push(r.url);
  }
  return picked;
}

/** An absolute page URL without its fragment, query or trailing slash; null if not http(s). */
function canonicalPage(href: string, base?: string): string | null {
  if (/^(mailto|tel|javascript):/i.test(href) || href.startsWith('#')) return null;
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.hostname.toLowerCase()}${path || '/'}`;
}

/**
 * Jina Reader's links summary ({text: url}, [[text, url]] or
 * [{text, url}]) plus the `[text](url)` links in the page's markdown.
 */
export function pageLinks(content: string, summary: unknown): PageLink[] {
  const links: PageLink[] = [];
  if (Array.isArray(summary)) {
    for (const l of summary) {
      if (Array.isArray(l) && typeof l[0] === 'string' && typeof l[1] === 'string')
        links.push({ text: l[0], url: l[1] });
      else if (l && typeof l === 'object' && typeof (l as { url?: unknown }).url === 'string') {
        links.push({
          text: String((l as { text?: unknown }).text ?? ''),
          url: (l as { url: string }).url,
        });
      }
    }
  } else if (summary && typeof summary === 'object') {
    for (const [text, url] of Object.entries(summary)) if (typeof url === 'string') links.push({ text, url });
  }
  const re = /(?<!!)\[([^\]\n]{0,200})\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) links.push({ text: m[1], url: m[2] });
  return links;
}

/**
 * Share `total` characters between pages: evenly, with what short pages
 * don't use passed on to the longer ones. Returns each page's allowance.
 */
export function splitBudget(lengths: number[], total: number): number[] {
  const out = lengths.map(() => 0);
  let remaining = total;
  let open = lengths.map((_, i) => i);
  while (open.length > 0 && remaining > 0) {
    const share = Math.floor(remaining / open.length);
    if (share === 0) break;
    const next: number[] = [];
    for (const i of open) {
      const give = Math.min(share, lengths[i] - out[i]);
      out[i] += give;
      remaining -= give;
      if (out[i] < lengths[i]) next.push(i);
    }
    if (next.length === open.length) break; // every page took a full share; nothing left over to pass on
    open = next;
  }
  return out;
}

/** Same-site duplicate or same normalized name among the user's companies. */
export function findDuplicateCompany<T extends { website: string | null; name_normalized: string }>(
  companies: T[],
  homepage: string,
  nameNormalized: string | null,
): T | null {
  return (
    companies.find((c) => c.website && sameSite(c.website, homepage)) ??
    (nameNormalized ? companies.find((c) => c.name_normalized === nameNormalized) : undefined) ??
    null
  );
}
