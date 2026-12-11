import { normalizeCompanyName } from '@/lib/companies';

import { findDuplicateCompany, guessCompanyName, homepageFor, sameSite } from './pages';
import { probeHomepage, readSitePage, type HomepageProbe } from './read';

/**
 * Checks before a company is added from its homepage URL: the address is a
 * web address, it loads (directly, or through Jina Reader when the site
 * blocks plain requests), it doesn't redirect to another site, and the
 * company isn't already in Mendel (same site, or same name). The name is
 * the one typed, else a guess from the homepage title (the profile run may
 * replace a guessed name with the one the site uses).
 */

export type NewCompany = {
  name: string;
  nameNormalized: string;
  website: string;
  nameGuessed: boolean;
};

export type NewCompanyRefusal = {
  error: string;
  status: number;
  existing?: { id: string; name: string };
};

export type CreateDeps = {
  probe: (url: string) => Promise<HomepageProbe | null>;
  read: (url: string) => Promise<{ url: string; title: string | null }>;
};

const defaultDeps: CreateDeps = { probe: probeHomepage, read: readSitePage };

export async function prepareNewCompany(
  input: { url: string; name: string | null },
  existing: {
    id: string;
    name: string;
    name_normalized: string;
    website: string | null;
  }[],
  overrides: Partial<CreateDeps> = {},
): Promise<NewCompany | NewCompanyRefusal> {
  const deps = { ...defaultDeps, ...overrides };
  const homepage = homepageFor(input.url);
  if (!homepage)
    return {
      error: 'Enter the company’s website address, e.g. https://www.example.com',
      status: 400,
    };

  const typedName = input.name?.replace(/\s+/g, ' ').trim() || null;
  if (typedName && normalizeCompanyName(typedName).length < 2) return { error: 'That name is too short', status: 400 };

  // A duplicate needs no network: same site or same typed name.
  const before = findDuplicateCompany(existing, homepage, typedName ? normalizeCompanyName(typedName) : null);
  if (before) return duplicate(before);

  let page: {
    url: string;
    title: string | null;
    siteName: string | null;
  } | null = null;
  const probed = await deps.probe(homepage);
  if (probed)
    page = {
      url: probed.finalUrl,
      title: probed.title,
      siteName: probed.siteName,
    };
  else {
    const read = await deps.read(homepage).catch(() => null);
    if (read) page = { url: read.url, title: read.title, siteName: null };
  }
  if (!page)
    return {
      error: `${homepage} couldn't be read. Check the address, or try the site's www. form.`,
      status: 422,
    };
  if (!sameSite(page.url, homepage)) {
    return {
      error: `${homepage} redirects to ${new URL(page.url).origin}/, another site. Add that address instead if it's the same company.`,
      status: 422,
    };
  }

  const website = homepageFor(page.url) ?? homepage;
  const name = typedName ?? guessCompanyName(page, website);
  const nameNormalized = normalizeCompanyName(name);
  const after = findDuplicateCompany(existing, website, nameNormalized);
  if (after) return duplicate(after);
  return { name, nameNormalized, website, nameGuessed: !typedName };
}

function duplicate(company: { id: string; name: string }): NewCompanyRefusal {
  return {
    error: `${company.name} is already in your companies.`,
    status: 409,
    existing: { id: company.id, name: company.name },
  };
}
