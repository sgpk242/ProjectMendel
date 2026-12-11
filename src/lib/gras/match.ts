import type { ClassResult } from '@/lib/product-classes/classify';
import { categoryCheck } from '@/lib/product-classes/category-check';
import { decideByTree } from '@/lib/product-classes/decide';

/**
 * What a new GRAS notice does in Mendel:
 * - 'company': its notifier is a company already in Mendel → record the
 *   product on that company, whatever the class map says;
 * - otherwise, by the model's confidence that the substance belongs on the
 *   product class map:
 *   - 'add': ≥ 0.70 in an existing class → add the company and the product;
 *   - 'review': 0.40–0.70, or a new class proposed, or no notifier name →
 *     store it for review on /maintenance; nothing added yet;
 *   - 'ignore': < 0.40 → not stored; the next check analyzes it again;
 * - 'retry': the model gave no answer for it → not stored; analyzed again
 *   on the next check.
 */
export type GrasAction = 'company' | 'add' | 'review' | 'ignore' | 'retry';

export type GrasDecision = {
  action: GrasAction;
  /** Name for the notice's product (matched to an existing one, or created). Null unless 'company' / 'add'. */
  productName: string | null;
};

export function decideNotice(
  notice: { substance: string; notifierName: string | null },
  knownCompanyId: string | null,
  cls: ClassResult | null,
): GrasDecision {
  const productName = cls?.shortName || notice.substance;
  if (knownCompanyId) return { action: 'company', productName };
  const decision = decideByTree(cls, { family: 'review' });
  // A notice with no notifier name can't add a company, and a substance
  // named like a family ("probiotic cultures") may not be one product: a
  // human decides.
  if (decision === 'add') {
    return notice.notifierName && categoryCheck(productName) === null
      ? { action: 'add', productName }
      : { action: 'review', productName: null };
  }
  return { action: decision, productName: null };
}

/** "GRAS notice GRN 1375 (pending): intended for use as an ingredient in …" for the developer link. */
export function developerDetail(grn: number, fdaLetter: string | null, intendedUse: string | null): string {
  const status = !fdaLetter || /pending/i.test(fdaLetter) ? 'pending' : fdaLetter.replace(/^FDA\s+/i, 'FDA ').trim();
  const use = intendedUse ? `: ${intendedUse.replace(/^Intended\s+/i, 'intended ').replace(/\s+/g, ' ').trim()}` : '';
  return `GRAS notice GRN ${grn} (${status})${use}`.slice(0, 500);
}
