import type { CompanyRole } from '@/lib/constants';
import { normalizeName } from '@/lib/pubchem';

/**
 * The Companies directory on the Competitive Intelligence page: each company
 * with the products it supplies, buys or develops. Pure, shared by the page
 * and tests.
 */

export type DirectoryProduct = { id: string; name: string; role: CompanyRole; detail: string | null };

/** A followed newsroom: the company's 'newsroom' feed query. */
export type DirectoryNewsroom = {
  queryId: string;
  url: string;
  /** RSS / Atom feed it's read through; null = the page is read. */
  feedUrl: string | null;
  lastRunAt: string | null;
};

export type DirectoryCompany = {
  id: string;
  name: string;
  website: string | null;
  products: DirectoryProduct[];
  /** How many linked products had evidence from an ingested source. */
  sourceLinks: number;
  newsroom: DirectoryNewsroom | null;
  /** Followed by the user (`companies.followed_at` set). */
  followed: boolean;
};

export function buildDirectory(
  companies: { id: string; name: string; website: string | null; followed_at?: string | null }[],
  links: { company_id: string; product_idea_id: string; role: CompanyRole; detail: string | null; source_id: string | null }[],
  productNames: Map<string, string>,
  newsrooms: Map<string, DirectoryNewsroom> = new Map(),
): DirectoryCompany[] {
  const byCompany = new Map<string, DirectoryCompany>(
    companies.map((c) => [
      c.id,
      {
        id: c.id,
        name: c.name,
        website: c.website,
        products: [],
        sourceLinks: 0,
        newsroom: newsrooms.get(c.id) ?? null,
        followed: Boolean(c.followed_at),
      },
    ]),
  );
  for (const link of links) {
    const company = byCompany.get(link.company_id);
    const name = productNames.get(link.product_idea_id);
    if (!company || !name) continue;
    company.products.push({ id: link.product_idea_id, name, role: link.role, detail: link.detail });
    if (link.source_id) company.sourceLinks++;
  }
  for (const company of byCompany.values()) {
    company.products.sort((a, b) => a.name.localeCompare(b.name));
  }
  return [...byCompany.values()];
}

/** "Following" = companies the user follows; "all" = everything found. */
export type DirectoryScope = 'following' | 'all';

export type DirectoryFilters = { query: string; role: CompanyRole | 'all'; scope?: DirectoryScope };

/**
 * Companies matching the search (company or product name) and role, most
 * products first. With a role filter, only companies in that role are kept;
 * with scope "following", only companies the user follows.
 */
export function filterDirectory(companies: DirectoryCompany[], filters: DirectoryFilters): DirectoryCompany[] {
  const words = normalizeName(filters.query).split(' ').filter(Boolean);
  const matches = (c: DirectoryCompany) => {
    if (words.length === 0) return true;
    const text = normalizeName([c.name, ...c.products.map((p) => p.name)].join(' '));
    return words.every((w) => text.includes(w));
  };
  return companies
    .filter((c) => filters.role === 'all' || c.products.some((p) => p.role === filters.role))
    .filter((c) => filters.scope !== 'following' || c.followed)
    .filter(matches)
    .sort((a, b) => b.products.length - a.products.length || a.name.localeCompare(b.name));
}
