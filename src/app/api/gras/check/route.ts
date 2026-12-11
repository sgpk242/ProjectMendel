import { NextResponse } from 'next/server';

import { grasCheckMessage, runGrasCheck } from '@/lib/gras/run';
import { createClient } from '@/lib/supabase/server';

// Up to 50 FDA detail pages and a few Groq calls on the first check.
export const maxDuration = 300;

/**
 * POST /api/gras/check — read page 1 of FDA's GRAS Notice Inventory and
 * record new notices (see `runGrasCheck()`). Returns the counts and a
 * one-line summary. The time and result are kept in `gras_checks`.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Recorded either way, so the page can show when FDA was last checked.
  // A failure to record it doesn't fail the check.
  const record = async (message: string | null, error: string | null) => {
    await supabase
      .from('gras_checks')
      .upsert({ user_id: user.id, checked_at: new Date().toISOString(), message, error }, { onConflict: 'user_id' });
  };

  try {
    const outcome = await runGrasCheck(supabase, user.id);
    const message = grasCheckMessage(outcome);
    await record(message, null);
    return NextResponse.json({ ...outcome, message });
  } catch (err) {
    const error = err instanceof Error ? err.message : 'GRAS check failed';
    await record(null, error);
    return NextResponse.json({ error }, { status: 500 });
  }
}
