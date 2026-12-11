import { NextResponse } from 'next/server';

import { loadClassMap } from '@/lib/product-classes/store';
import { createClient } from '@/lib/supabase/server';

/**
 * PUT /api/product-classes/[id]/watch — watch a class (and so everything
 * under it): GRAS notices from unknown companies in it are added.
 * DELETE — stop watching it.
 */
export async function PUT(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setWatched(params, true);
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setWatched(params, false);
}

async function setWatched(params: Promise<{ id: string }>, watch: boolean) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (watch) {
    const { map } = await loadClassMap(supabase);
    if (!map.byId.has(id) || id === map.rootId) return NextResponse.json({ error: 'Unknown class' }, { status: 400 });
    const { error } = await supabase
      .from('watched_product_classes')
      .upsert({ user_id: user.id, class_id: id }, { onConflict: 'user_id,class_id', ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  } else {
    const { error } = await supabase.from('watched_product_classes').delete().eq('user_id', user.id).eq('class_id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, watched: watch });
}
