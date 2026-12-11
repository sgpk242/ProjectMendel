import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database } from '@/lib/types/database';

import { slugifyClassId, type ClassMap } from './tree';

type Supabase = SupabaseClient<Database>;

/**
 * Resolving an item in a class review queue on /maintenance (GRAS notices,
 * products found on company websites):
 * - 'use': approve it in an existing class;
 * - 'add': add a new class to the map (under an existing one), then approve it there;
 * - 'dismiss': delete it; it's no longer tracked, and a later run may find it again.
 */
export type ReviewAction =
  | { action: 'dismiss' }
  | { action: 'use'; classId: string }
  | { action: 'add'; newClass: { name: string; parentId: string } };

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** A review action from a request body, or an error message. */
export function parseReviewAction(body: Record<string, unknown>): ReviewAction | string {
  if (body.action === 'dismiss') return { action: 'dismiss' };
  if (body.action === 'use' && typeof body.classId === 'string' && body.classId)
    return { action: 'use', classId: body.classId };
  if (body.action === 'add' && body.newClass && typeof body.newClass === 'object') {
    const { name, parentId } = body.newClass as Record<string, unknown>;
    if (typeof name !== 'string' || typeof parentId !== 'string') return 'newClass needs a name and a parentId';
    return { action: 'add', newClass: { name, parentId } };
  }
  return "action must be 'use' (with classId), 'add' (with newClass) or 'dismiss'";
}

/**
 * The class an approved item goes into: the chosen existing class, or a new
 * class added to the map (stored in product_class_additions, with `example`
 * as its first example). Throws ReviewError for an unknown or duplicate class.
 */
export async function chooseReviewClass(
  supabase: Supabase,
  userId: string,
  action: Exclude<ReviewAction, { action: 'dismiss' }>,
  loadClasses: (supabase: Supabase) => Promise<{ map: ClassMap }>,
  example: string,
): Promise<{ classId: string; className: string }> {
  let { map } = await loadClasses(supabase);
  let classId: string;
  if (action.action === 'add') {
    const name = action.newClass.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 80) throw new ReviewError('A class name (up to 80 characters) is required', 400);
    if (!map.byId.has(action.newClass.parentId)) throw new ReviewError('Unknown parent class', 400);
    const taken = [...map.byId.values()].find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (taken) throw new ReviewError(`"${taken.name}" is already in the map; use it instead`, 400);
    classId = slugifyClassId(name, new Set(map.byId.keys()));
    const { error: insertError } = await supabase.from('product_class_additions').insert({
      user_id: userId,
      class_id: classId,
      parent_id: action.newClass.parentId,
      name,
      examples: [example.slice(0, 120)],
    });
    if (insertError) throw new Error(`Failed to add the class: ${insertError.message}`);
    ({ map } = await loadClasses(supabase));
  } else {
    classId = action.classId;
  }
  const cls = map.byId.get(classId);
  if (!cls || classId === map.rootId) throw new ReviewError('Unknown class', 400);
  return { classId, className: cls.name };
}
