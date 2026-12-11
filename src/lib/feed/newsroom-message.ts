/**
 * What a newsroom run (follow, or ▶ Run) says to the user. "No posts found"
 * means the page or feed had nothing recognisable as a post; "No new posts"
 * means it did, but all were seen before (or, on the first read, older than
 * 180 days or undated).
 */
export type NewsroomRunResult = {
  added?: number;
  emptyNewsrooms?: number;
  emptyNotes?: string[];
  notes?: string[];
  errors?: string[];
  error?: string;
};

export function newsroomRunMessage(ok: boolean, body: NewsroomRunResult): string {
  if (!ok) return body.error ?? 'Failed';
  if (body.errors?.length) return `Error: ${body.errors.join('; ')}`;
  if (body.emptyNewsrooms) {
    return body.emptyNotes?.length ? `No posts found. Why: ${body.emptyNotes.join('; ')}.` : 'No posts found';
  }
  const added = body.added ?? 0;
  if (added === 0) return body.notes?.length ? `No new posts. Note: ${body.notes.join('; ')}.` : 'No new posts';
  return `${added} new ${added === 1 ? 'post' : 'posts'} in the Sources Feed`;
}
