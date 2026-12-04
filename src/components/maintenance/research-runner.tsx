'use client';

import { BatchRunner } from './batch-runner';

/** Researches rated products that were never researched, one per request. */
export function ResearchRunner({ pending }: { pending: number }) {
  return (
    <BatchRunner
      endpoint="/api/maintenance/research-products"
      total={pending}
      label={(n) => `Research ${n} rated products`}
      runningLabel="Researching"
      doneText="Every rated product has been researched."
    />
  );
}
