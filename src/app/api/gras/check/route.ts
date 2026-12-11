import { NextResponse } from 'next/server';

import { grasCheckMessage, runGrasCheck } from '@/lib/gras/run';
import { createClient } from '@/lib/supabase/server';

// Up to 50 FDA detail pages and a few Groq calls on the first check.
export const maxDuration = 300;

/**
 * POST /api/gras/check — read page 1 of FDA's GRAS Notice Inventory and
 * record new notices (see `runGrasCheck()`). Returns the counts and a
 * one-line summary.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const outcome = await runGrasCheck(supabase, user.id);
    return NextResponse.json({ ...outcome, message: grasCheckMessage(outcome) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'GRAS check failed' }, { status: 500 });
  }
}
