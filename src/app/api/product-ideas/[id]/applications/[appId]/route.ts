import { NextResponse } from 'next/server';

import { createClient } from '@/lib/supabase/server';

/** DELETE /api/product-ideas/[id]/applications/[appId] — remove an application from a product. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; appId: string }> },
) {
  const { id, appId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('product_applications')
    .delete()
    .eq('id', appId)
    .eq('product_idea_id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: `Failed to remove application: ${error.message}` }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Application not found' }, { status: 404 });
  }
  return NextResponse.json({ id: data.id }, { status: 200 });
}
