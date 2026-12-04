'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** × button that DELETEs `url` and refreshes the page. */
export function RemoveButton({ url, label }: { url: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleClick() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) setFailed(true);
      else router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title={failed ? 'Removing failed — try again' : label}
      className={`disabled:opacity-50 ${failed ? 'text-red-400' : 'text-muted hover:text-red-400'}`}
    >
      ×
    </button>
  );
}
