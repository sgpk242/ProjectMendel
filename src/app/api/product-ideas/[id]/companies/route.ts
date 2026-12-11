import { NextResponse } from 'next/server';

import { parseManualCompany } from '@/lib/manual-company';
import { saveCompanyLinks } from '@/lib/research';
import { createClient } from '@/lib/supabase/server';

/**
 * POST /api/product-ideas/[id]/companies — add a supplier, buyer or
 * developer by hand. Body: `{ name, role, evidenceUrl, detail? }`; the
 * evidence URL (a page showing the company's role) is required.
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

  const parsed = parseManualCompany(body);
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { name, role, detail, evidenceUrl } = parsed.value;

  const { data: product } = await supabase.from('product_ideas').select('id').eq('id', id).maybeSingle();
  if (!product) {
    return NextResponse.json({ error: 'Product idea not found' }, { status: 404 });
  }

  try {
    await saveCompanyLinks(supabase, user.id, id, [
      {
        name,
        role,
        detail,
        evidenceUrl,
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
