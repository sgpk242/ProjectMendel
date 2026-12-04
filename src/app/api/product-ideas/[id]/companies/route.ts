import { NextResponse } from 'next/server';

import { COMPANY_ROLES, type CompanyRole } from '@/lib/constants';
import { saveCompanyLinks } from '@/lib/research';
import { createClient } from '@/lib/supabase/server';

/**
 * POST /api/product-ideas/[id]/companies — add a supplier, buyer or
 * developer by hand. Body: `{ name, role, detail? }`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { name, role, detail } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) {
    return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 });
  }
  if (!COMPANY_ROLES.includes(role as CompanyRole)) {
    return NextResponse.json({ error: `role must be one of: ${COMPANY_ROLES.join(', ')}` }, { status: 400 });
  }
  if (detail !== undefined && detail !== null && typeof detail !== 'string') {
    return NextResponse.json({ error: 'detail must be a string or null' }, { status: 400 });
  }

  const { data: product } = await supabase.from('product_ideas').select('id').eq('id', id).maybeSingle();
  if (!product) {
    return NextResponse.json({ error: 'Product idea not found' }, { status: 404 });
  }

  try {
    await saveCompanyLinks(supabase, user.id, id, [
      {
        name: name.trim(),
        role: role as CompanyRole,
        detail: typeof detail === 'string' && detail.trim() ? detail.trim() : null,
        evidenceUrl: null,
        sourceId: null,
        quote: null,
        foundBy: 'manual',
      },
    ]);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 201 });
}
