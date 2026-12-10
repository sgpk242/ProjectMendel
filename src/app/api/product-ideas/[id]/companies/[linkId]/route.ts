import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/** DELETE /api/product-ideas/[id]/companies/[linkId] — remove a supplier / buyer from a product. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; linkId: string }> },
) {
  const { id, linkId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('product_companies')
    .delete()
    .eq('id', linkId)
    .eq('product_idea_id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: `Failed to remove company: ${error.message}` }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Company link not found' }, { status: 404 });
  }
  return NextResponse.json({ id: data.id }, { status: 200 });
}
