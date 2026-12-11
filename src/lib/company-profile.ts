import { COMPANY_ROLES, type CompanyRole } from '@/lib/constants';

/**
 * A company's page under Competitive Intelligence: the products it
 * supplies, buys or develops (with the evidence for each), and the sources
 * that evidence came from. Pure, shared by the page and tests.
 */

export type CompanyLink = {
  id: string;
  product_idea_id: string;
  role: CompanyRole;
  detail: string | null;
  source_id: string | null;
  evidence_url: string | null;
  quote: string | null;
};

export type ProfileProduct = CompanyLink & { productName: string };

export type ProfileSource = { id: string; title: string | null; date: string };

export type CompanyProfile = {
  byRole: { role: CompanyRole; products: ProfileProduct[] }[];
  sources: ProfileSource[];
};

/**
 * Products grouped by role (only roles with any), sorted by name; de-listed
 * products (missing from `products`) are left out. Sources are those cited
 * as evidence, newest first by publish date, else capture date.
 */
export function buildCompanyProfile(
  links: CompanyLink[],
  products: Map<string, string>,
  sources: { id: string; title: string | null; published_date: string | null; captured_at: string }[],
): CompanyProfile {
  const kept = links
    .filter((l) => products.has(l.product_idea_id))
    .map((l) => ({ ...l, productName: products.get(l.product_idea_id)! }));

  const byRole = COMPANY_ROLES.map((role) => ({
    role,
    products: kept.filter((l) => l.role === role).sort((a, b) => a.productName.localeCompare(b.productName)),
  })).filter((g) => g.products.length > 0);

  const cited = new Set(kept.map((l) => l.source_id).filter((id): id is string => Boolean(id)));
  const profileSources = sources
    .filter((s) => cited.has(s.id))
    .map((s) => ({ id: s.id, title: s.title, date: s.published_date ?? s.captured_at.slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return { byRole, sources: profileSources };
}
