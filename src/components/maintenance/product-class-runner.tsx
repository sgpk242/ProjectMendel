'use client';

import { BatchRunner } from './batch-runner';

/** Places products the model hasn't looked at in the product class map, 40 per request. */
export function ProductClassRunner({ pending }: { pending: number }) {
  return (
    <BatchRunner
      endpoint="/api/maintenance/product-classes"
      total={pending}
      label={(n) => `Classify ${n} products`}
      runningLabel="Classifying"
      doneText="Every product has been placed in the class map."
    />
  );
}
