import type { ClassResult } from './classify';
import { CLASS_CONFIDENCE_THRESHOLD, CLASS_REVIEW_THRESHOLD } from './tree';

/**
 * Whether a new product (from a GRAS notice or a company's website) is
 * tracked, by the model's confidence that it belongs on the product class map:
 * - 'add': ≥ 0.70 in an existing class, no new class proposed;
 * - 'review': 0.40–0.70, or a new class proposed → review queue on /maintenance;
 * - 'ignore': < 0.40, or no class at all → not stored;
 * - 'retry': the model gave no answer for it.
 */
export type TreeDecision = 'add' | 'review' | 'ignore' | 'retry';

export function decideByTree(cls: ClassResult | null): TreeDecision {
  if (!cls) return 'retry';
  const onMap = cls.classIds.length > 0 || cls.proposedClass;
  if (!onMap || cls.confidence < CLASS_REVIEW_THRESHOLD) return 'ignore';
  if (cls.confidence >= CLASS_CONFIDENCE_THRESHOLD && cls.classIds.length > 0 && !cls.proposedClass) return 'add';
  return 'review';
}
