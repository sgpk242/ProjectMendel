import type { GrasMatch } from '@/lib/constants';

import type { FamilyResult } from './family';

/**
 * What a new GRAS notice does in Mendel:
 * - its notifier is a company already in Mendel → record it on that company
 *   ('company'), whatever the substance;
 * - otherwise, its substance is in the same product family as a rated
 *   product → add the company and the product ('family');
 * - otherwise nothing is added ('none'); the notice is only listed.
 */
export type GrasDecision = {
  match: GrasMatch;
  /** Name for the notice's product (matched to an existing one, or created). Null for 'none'. */
  productName: string | null;
  /** Create the notifier as a new company ('family' only). */
  createCompany: boolean;
};

export function decideNotice(
  notice: { substance: string; notifierName: string | null },
  knownCompanyId: string | null,
  family: FamilyResult | null,
): GrasDecision {
  const productName = family?.shortName || notice.substance;
  if (knownCompanyId) return { match: 'company', productName, createCompany: false };
  if (notice.notifierName && family && family.trackedProductIds.length > 0) {
    return { match: 'family', productName, createCompany: true };
  }
  return { match: 'none', productName: null, createCompany: false };
}

/** "GRAS notice GRN 1375 (pending): intended for use as an ingredient in …" for the developer link. */
export function developerDetail(grn: number, fdaLetter: string | null, intendedUse: string | null): string {
  const status = !fdaLetter || /pending/i.test(fdaLetter) ? 'pending' : fdaLetter.replace(/^FDA\s+/i, 'FDA ').trim();
  const use = intendedUse ? `: ${intendedUse.replace(/^Intended\s+/i, 'intended ').replace(/\s+/g, ' ').trim()}` : '';
  return `GRAS notice GRN ${grn} (${status})${use}`.slice(0, 500);
}
