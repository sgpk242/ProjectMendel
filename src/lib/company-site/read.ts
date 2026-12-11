import { pageLinks, type PageLink } from './pages';

/** A page read through Jina Reader: its final URL, title, markdown and links. */
export type ReadPage = {
  url: string;
  title: string | null;
  text: string;
  links: PageLink[];
};

const USER_AGENT = 'Mozilla/5.0 (compatible; MendelResearch/1.0)';
const PROBE_TIMEOUT_MS = 12_000;

/** Read a page with Jina Reader (markdown plus its links summary). Throws when it can't. */
export async function readSitePage(url: string): Promise<ReadPage> {
  const apiKey = process.env.JINA_API_KEY;
  if (!apiKey) throw new Error('JINA_API_KEY is not set');
  const res = await fetch(`https://r.jina.ai/${url}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'X-With-Links-Summary': 'true',
    },
  });
  if (!res.ok) throw new Error(`Jina Reader request failed: ${res.status} ${res.statusText}`);
  const body = (await res.json()) as {
    data?: { url?: string; title?: string; content?: string; links?: unknown };
  };
  const text = body.data?.content?.trim() ?? '';
  if (!text) throw new Error('Jina Reader returned no content');
  return {
    url: body.data?.url || url,
    title: body.data?.title?.trim() || null,
    text,
    links: pageLinks(text, body.data?.links),
  };
}

export type HomepageProbe = {
  finalUrl: string;
  title: string | null;
  siteName: string | null;
};

/**
 * Fetch a homepage directly (following redirects) for its final address,
 * `<title>` and `og:site_name`. Null when it doesn't load (some sites block
 * plain requests; the caller then tries Jina Reader).
 */
export async function probeHomepage(url: string): Promise<HomepageProbe | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return null;
    }
    const html = (await res.text()).slice(0, 200_000);
    return { finalUrl: res.url || url, ...htmlTitle(html) };
  } catch {
    return null;
  }
}

/** `<title>` and `og:site_name` from a page's HTML. */
export function htmlTitle(html: string): {
  title: string | null;
  siteName: string | null;
} {
  const decode = (s: string) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&#0?39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/\s+/g, ' ')
      .trim();
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const site =
    /<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ??
    /<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:site_name["']/i.exec(html)?.[1];
  return {
    title: title ? decode(title) || null : null,
    siteName: site ? decode(site) || null : null,
  };
}
