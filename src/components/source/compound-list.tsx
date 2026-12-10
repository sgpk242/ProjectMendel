'use client';

import Link from 'next/link';

import { InterestRating } from '@/components/product/interest-rating';

export type CompoundItem = {
  id: string;
  name: string;
  description: string | null;
  context: string | null;
  relevanceScore: number | null;
  interestRating: number | null;
  /** `chunks.chunk_index` the context snippet came from, when recorded. */
  chunkIndex: number | null;
};

type Props = {
  compounds: CompoundItem[];
};

export function CompoundList({ compounds }: Props) {
  if (compounds.length === 0) {
    return (
      <p className="text-sm text-muted">
        No biomanufacturing compounds were identified in this source.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {compounds.map((compound) => {
        // Every compound's product page is linked (it can be rated there),
        // except de-listed ones (0), which you've dismissed; they can be
        // restored from /products.
        const hasProductPage = compound.interestRating !== 0;

        return (
          <div
            key={compound.id}
            className={`rounded-md border border-border px-3 py-2 transition-colors ${
              hasProductPage ? 'hover:border-accent/50' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              {hasProductPage ? (
                <Link
                  href={`/product/${compound.id}`}
                  className="text-sm font-medium text-accent hover:underline"
                >
                  {compound.name}
                </Link>
              ) : (
                <span className="text-sm font-medium">{compound.name}</span>
              )}
              <div className="flex items-center gap-3">
                {compound.relevanceScore !== null && (
                  <span className="rounded bg-accent/10 px-1.5 py-0.5 text-xs text-accent">
                    {Math.round(compound.relevanceScore * 100)}%
                  </span>
                )}
                <InterestRating productId={compound.id} rating={compound.interestRating} />
              </div>
            </div>
            {compound.description && (
              <p className="mt-1 text-xs text-muted">{compound.description}</p>
            )}
            {compound.context && (
              <p className="mt-1 text-xs italic text-muted/80">
                &ldquo;{compound.context}&rdquo;
                {compound.chunkIndex !== null ? (
                  <span className="ml-1.5 not-italic text-muted/60">
                    (passage {compound.chunkIndex + 1})
                  </span>
                ) : null}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
