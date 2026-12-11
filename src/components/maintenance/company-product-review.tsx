'use client';

import Link from 'next/link';

import { COMPANY_ROLE_LABELS } from '@/lib/constants';

import { CategoryBadge, ClassReviewControls, type ReviewClassOption, type ReviewNotice } from './gras-class-review';

export type CompanyProductReviewItem = {
  id: string;
  companyId: string;
  companyName: string;
  productName: string;
  otherNames: string[];
  role: 'supplier' | 'developer';
  evidenceUrl: string;
  quote: string | null;
  classId: string | null;
  confidence: number | null;
  proposed: ReviewNotice['proposed'];
  /** The name reads like a family of products ("probiotics"), not one product. */
  looksLikeCategory: boolean;
};

/**
 * Products found on company websites (Add company / Refresh profile) that
 * the model was 40–70% sure belong on the class map, or for which it
 * proposed a new class. Approving one adds the product and links the
 * company to it; deleting one drops it (a later refresh may find it again).
 */
export function CompanyProductReview({
  items,
  classes,
  rootId,
}: {
  items: CompanyProductReviewItem[];
  classes: ReviewClassOption[];
  rootId: string;
}) {
  if (items.length === 0) return <p className="text-sm text-muted">No products from company websites waiting for review.</p>;
  return (
    <ul className="space-y-4">
      {items.map((item) => (
        <li key={item.id} className="rounded-md border border-border/60 p-3">
          <p className="text-sm">
            <span className="font-medium">{item.productName}</span>
            {item.otherNames.length > 0 ? <span className="text-muted"> ({item.otherNames.join(', ')})</span> : null}
            <span className="text-muted">
              {' '}
              · {COMPANY_ROLE_LABELS[item.role].toLowerCase()}:{' '}
              <Link href={`/competitive-intelligence/company/${item.companyId}`} className="text-accent hover:underline">
                {item.companyName}
              </Link>
            </span>
            {item.looksLikeCategory ? <CategoryBadge /> : null}
          </p>
          <p className="mt-1 text-xs text-muted">
            {item.quote ? <>“{item.quote}” </> : null}
            <a href={item.evidenceUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">
              page ↗
            </a>
          </p>
          <ClassReviewControls
            endpoint={`/api/company-product-reviews/${item.id}`}
            classes={classes}
            rootId={rootId}
            classId={item.classId}
            confidence={item.confidence}
            proposed={item.proposed}
            deleteTitle="Don't add this product. A later profile refresh may find it again."
            approved={(data) => `Approved in ${data.className}: product added and linked to ${item.companyName}.`}
          />
        </li>
      ))}
    </ul>
  );
}
