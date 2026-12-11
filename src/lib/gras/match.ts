import type { GrasMatch } from '@/lib/constants';
import type { ClassResult } from '@/lib/product-classes/classify';
import { CLASS_CONFIDENCE_THRESHOLD } from '@/lib/product-classes/tree';

/**
 * What a GRAS notice does in Mendel:
 * - its notifier is a company already in Mendel → record it on that company
 *   ('company'), whatever the substance;
 * - otherwise, its substance is placed in the class map with confidence
 *   ≥ 0.70 and no new class was proposed:
 *   - in a watched class (or under a watched branch) → add the company and
 *     the product ('family');
 *   - otherwise nothing is added ('none');
 * - otherwise (uncertain, or the map lacks a class for it) → 'none', and the
 *   notice waits for review on /maintenance (`review: 'pending'`).
 * A notice the model couldn't classify at all is 'none' without review; it
 * is classified again on the next check.
 */
export type GrasDecision = {
  match: GrasMatch;
  /** Name for the notice's product (matched to an existing one, or created). Null for 'none'. */
  productName: string | null;
  /** Create the notifier as a new company ('family' only). */
  createCompany: boolean;
  review: 'none' | 'pending';
};

/** Confident enough to act on without review. */
export function isConfident(cls: Pick<ClassResult, 'classIds' | 'confidence' | 'proposedClass'> | null): boolean {
  return !!cls && cls.classIds.length > 0 && cls.confidence >= CLASS_CONFIDENCE_THRESHOLD && !cls.proposedClass;
}

export function decideNotice(
  notice: { substance: string; notifierName: string | null },
  knownCompanyId: string | null,
  cls: ClassResult | null,
  /** The watched class covering the notice's first class, if any. */
  watchedClassId: string | null,
): GrasDecision {
  const productName = cls?.shortName || notice.substance;
  if (knownCompanyId) return { match: 'company', productName, createCompany: false, review: 'none' };
  if (!cls) return { match: 'none', productName: null, createCompany: false, review: 'none' };
  if (!isConfident(cls)) return { match: 'none', productName: null, createCompany: false, review: 'pending' };
  if (watchedClassId && notice.notifierName) return { match: 'family', productName, createCompany: true, review: 'none' };
  return { match: 'none', productName: null, createCompany: false, review: 'none' };
}

/** "GRAS notice GRN 1375 (pending): intended for use as an ingredient in …" for the developer link. */
export function developerDetail(grn: number, fdaLetter: string | null, intendedUse: string | null): string {
  const status = !fdaLetter || /pending/i.test(fdaLetter) ? 'pending' : fdaLetter.replace(/^FDA\s+/i, 'FDA ').trim();
  const use = intendedUse ? `: ${intendedUse.replace(/^Intended\s+/i, 'intended ').replace(/\s+/g, ' ').trim()}` : '';
  return `GRAS notice GRN ${grn} (${status})${use}`.slice(0, 500);
}
