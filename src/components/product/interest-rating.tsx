'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/**
 * 1–5 interest dots for a product. Clicking the current rating clears it
 * (back to never rated). Used on source pages, the products table and the
 * product page.
 */
export function InterestRating({
  productId,
  rating,
}: {
  productId: string;
  rating: number | null;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);

  async function setRating(value: number | null) {
    setSaving(true);
    await fetch(`/api/product-ideas/${productId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interest_rating: value }),
    });
    setSaving(false);
    router.refresh();
  }

  // Highlight every dot up to and including the hovered one, not just the
  // one under the cursor — falls back to the saved rating when not hovering.
  const highlightThrough = hovered ?? rating;

  return (
    <span
      className={`inline-flex gap-0.5 ${saving ? 'opacity-50' : ''}`}
      onMouseLeave={() => setHovered(null)}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          onClick={() => setRating(rating === i ? null : i)}
          onMouseEnter={() => setHovered(i)}
          disabled={saving}
          className="relative"
          title={rating === i ? 'Clear rating' : `Rate ${i}/5`}
        >
          <span
            className={`inline-block h-2 w-2 rounded-full transition-colors ${
              highlightThrough !== null && i <= highlightThrough
                ? 'bg-accent'
                : 'bg-border'
            }`}
          />
        </button>
      ))}
    </span>
  );
}
