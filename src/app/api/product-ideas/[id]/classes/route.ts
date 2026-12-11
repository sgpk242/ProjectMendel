import { NextResponse } from 'next/server';

import { loadClassMap } from '@/lib/product-classes/store';
import { createClient } from '@/lib/supabase/server';

/**
 * POST /api/product-ideas/[id]/classes — add a class to a product by hand
 * (`{ classId }`); a manual class replaces a model one with the same id.
 * DELETE (`{ classId }`) — remove a class from the product. Either marks
 * the product as classified, so model runs leave it alone.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return change(request, params, 'add');
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return change(request, params, 'remove');
}

async function change(request: Request, params: Promise<{ id: string }>, op: 'add' | 'remove') {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let classId: unknown;
  try {
    ({ classId } = ((await request.json()) ?? {}) as Record<string, unknown>);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (typeof classId !== 'string' || !classId) return NextResponse.json({ error: 'classId is required' }, { status: 400 });

  const { data: product } = await supabase.from('product_ideas').select('id').eq('id', id).eq('user_id', user.id).maybeSingle();
  if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

  if (op === 'add') {
    const { map } = await loadClassMap(supabase);
    if (!map.byId.has(classId) || classId === map.rootId) return NextResponse.json({ error: 'Unknown class' }, { status: 400 });
    const { error } = await supabase
      .from('product_idea_classes')
      .upsert({ product_idea_id: id, class_id: classId, confidence: null, assigned_by: 'manual' }, { onConflict: 'product_idea_id,class_id' });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await supabase.from('product_idea_classes').delete().eq('product_idea_id', id).eq('class_id', classId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const { error } = await supabase.from('product_ideas').update({ classified_at: new Date().toISOString() }).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
