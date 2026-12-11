/**
 * FDA's GRAS Notice Inventory: the list (newest 50 notices, by GRN) and
 * each notice's detail page. Both are server-rendered HTML, read with a
 * direct fetch (Jina Reader blocks this host for anonymous use).
 */

export const GRAS_LIST_URL = 'https://www.hfpappexternal.fda.gov/scripts/fdcc/index.cfm?set=GRASNotices';

export function grasNoticeUrl(grn: number): string {
  return `${GRAS_LIST_URL}&id=${grn}`;
}

/** A row of the inventory list. */
export type GrasListRow = {
  grn: number;
  substance: string;
  /** ISO date, once FDA has closed its evaluation. */
  closureDate: string | null;
  /** "Pending", "FDA has no questions", "FDA ceased to evaluate at the notifier's request"… */
  fdaLetter: string;
  letterUrl: string | null;
};

/** The fields of a notice's detail page. */
export type GrasDetail = {
  substance: string | null;
  intendedUse: string | null;
  basis: string | null;
  notifier: string | null;
  notifierAddress: string | null;
  noticePdfUrl: string | null;
  closureDate: string | null;
  fdaLetter: string | null;
  letterUrl: string | null;
};

const USER_AGENT = 'Mozilla/5.0 (compatible; MendelGRASReader/1.0)';
const FETCH_TIMEOUT_MS = 30_000;

/** Parse the inventory list (`table#summaryTable`). */
export function parseNoticeList(html: string): GrasListRow[] {
  const table = tableById(html, 'summaryTable');
  if (!table) return [];
  const rows: GrasListRow[] = [];
  for (const [, row] of table.matchAll(/<tr\b[^>]*>([^]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([^]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 4) continue; // the header row has <th> cells
    const grn = Number.parseInt(text(cells[0]), 10);
    const substance = text(cells[1]);
    if (!Number.isFinite(grn) || !substance) continue;
    rows.push({
      grn,
      substance,
      closureDate: parseFdaDate(text(cells[2])),
      fdaLetter: letterText(cells[3]) || 'Pending',
      letterUrl: firstHref(cells[3]),
    });
  }
  return rows;
}

/** Parse a notice's detail page (`table#detailTable` label / value rows, substance in the heading). */
export function parseNoticeDetail(html: string): GrasDetail {
  const fields = new Map<string, string>();
  const table = tableById(html, 'detailTable') ?? '';
  for (const [, label, value] of table.matchAll(/<th\b[^>]*>([^]*?)<\/th>\s*<td\b[^>]*>([^]*?)<\/td>/gi)) {
    const key = text(label).replace(/:$/, '').toLowerCase();
    if (key && !fields.has(key)) fields.set(key, value);
  }
  const field = (name: string) => {
    const value = fields.get(name);
    return value === undefined ? null : text(value) || null;
  };
  const heading = /GRN No\.\s*\d+\s*<\/h1>\s*<h2[^>]*>([^]*?)<\/h2>/i.exec(html)?.[1] ?? null;
  const notice = fields.get('gras notice (releasable information)') ?? '';
  const letter = fields.get("fda's letter") ?? '';
  return {
    substance: heading ? text(heading) || null : null,
    intendedUse: field('intended use'),
    basis: field('basis'),
    notifier: field('notifier'),
    notifierAddress: fields.has('notifier address') ? lines(fields.get('notifier address')!) : null,
    noticePdfUrl: firstHref(notice),
    closureDate: parseFdaDate(field('date of closure') ?? ''),
    fdaLetter: letter ? letterText(letter) || null : null,
    letterUrl: firstHref(letter),
  };
}

/** "Jul 22, 2026" or "07/22/2026" → "2026-07-22". */
export function parseFdaDate(value: string): string | null {
  const s = value.trim();
  if (!s) return null;
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const date = numeric
    ? new Date(Date.UTC(Number(numeric[3]), Number(numeric[1]) - 1, Number(numeric[2])))
    : new Date(`${s} UTC`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export async function fetchNoticeList(): Promise<GrasListRow[]> {
  const rows = parseNoticeList(await fetchHtml(GRAS_LIST_URL));
  if (rows.length === 0) throw new Error('FDA’s GRAS inventory page had no notices (its layout may have changed)');
  return rows;
}

export async function fetchNoticeDetail(grn: number): Promise<GrasDetail> {
  return parseNoticeDetail(await fetchHtml(grasNoticeUrl(grn)));
}

async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`FDA GRAS inventory request failed: ${res.status} ${res.statusText}`);
  return res.text();
}

// --------------------------------------------------------------- helpers ---

function tableById(html: string, id: string): string | null {
  const start = html.search(new RegExp(`<table\\b[^>]*\\bid=["']${id}["']`, 'i'));
  if (start === -1) return null;
  const end = html.indexOf('</table>', start);
  return html.slice(start, end === -1 ? undefined : end);
}

/** Visible text: tags dropped, entities decoded, spaces collapsed. */
function text(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<sup\b[^>]*>\s*/gi, '^').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Multi-line text (an address): one line per <br>, joined with ", ". */
function lines(html: string): string | null {
  const parts = html
    .split(/<br\s*\/?>/i)
    .map(text)
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** "FDA has no questions (in PDF) (210 kB)" → "FDA has no questions". */
function letterText(html: string): string {
  return text(html)
    .replace(/\(\s*in PDF\s*\)/gi, '')
    .replace(/\(\s*[\d.,]+\s*[kKmM]?B\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function firstHref(html: string): string | null {
  const href = /<a\b[^>]*\bhref=["']([^"']+)["']/i.exec(html)?.[1];
  if (!href || href.startsWith('javascript:')) return null;
  try {
    return new URL(decodeEntities(href), GRAS_LIST_URL).toString().replace(/^http:\/\/www\.fda\.gov/, 'https://www.fda.gov');
  } catch {
    return null;
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  times: '×',
  ge: '≥',
  le: '≤',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  kappa: 'κ',
  prime: '′',
  reg: '®',
  trade: '™',
  deg: '°',
  micro: 'µ',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}
