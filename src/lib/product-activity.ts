/**
 * The product page's activity timeline: every source that mentions the
 * product, newest first by publish date (capture date when the publish date
 * is unknown).
 */

export type ActivityDated = { published_date: string | null; captured_at: string };

/** The date an item is placed at on the timeline, as YYYY-MM-DD. */
export function activityDate(item: ActivityDated): string {
  return (item.published_date ?? item.captured_at).slice(0, 10);
}

export function sortActivity<T extends ActivityDated>(items: T[]): T[] {
  return [...items].sort((a, b) => activityDate(b).localeCompare(activityDate(a)));
}
