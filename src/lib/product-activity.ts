/**
 * The product page's activity timeline: every source that mentions the
 * product, newest first by publish date (capture date when the publish date
 * is unknown), plus the day the product was added to Mendel and what added
 * it (a source, a GRAS notice, a company's website, or by hand).
 */

export type ActivityDated = { published_date: string | null; captured_at: string };

/** The date an item is placed at on the timeline, as YYYY-MM-DD. */
export function activityDate(item: ActivityDated): string {
  return (item.published_date ?? item.captured_at).slice(0, 10);
}

export function sortActivity<T extends ActivityDated>(items: T[]): T[] {
  return [...items].sort((a, b) => activityDate(b).localeCompare(activityDate(a)));
}

/** The latest of the given dates (YYYY-MM-DD or ISO timestamps), as YYYY-MM-DD; null when there are none. */
export function latestDate(dates: (string | null | undefined)[]): string | null {
  const days = dates.filter((d): d is string => Boolean(d)).map((d) => d.slice(0, 10));
  return days.length > 0 ? days.sort().at(-1)! : null;
}

/** What added a product to Mendel, for the timeline's "Added" entry. */
export type AddedOrigin =
  | { kind: 'source'; at: string; sourceId: string; title: string | null }
  | { kind: 'gras'; at: string; grn: number; notifier: string | null }
  | { kind: 'company'; at: string; companyId: string; companyName: string }
  | { kind: 'unknown' };

export type AddedEvent = { date: string; origin: AddedOrigin };

/** How close a record's timestamp must be to the product's creation to count as what created it. */
const SAME_MOMENT_MS = 10 * 60_000;

/**
 * The "Added to Mendel" event: the product's creation date, and the
 * candidate record (source link, GRAS notice, company-website link) made
 * closest to that moment, within 10 minutes. Otherwise the origin is unknown
 * (added by hand, or its origin has since been deleted).
 */
export function addedEvent(createdAt: string, candidates: Exclude<AddedOrigin, { kind: 'unknown' }>[]): AddedEvent {
  const created = Date.parse(createdAt);
  let best: { origin: AddedOrigin; gap: number } | null = null;
  for (const c of candidates) {
    const gap = Math.abs(Date.parse(c.at) - created);
    if (Number.isFinite(gap) && gap <= SAME_MOMENT_MS && (!best || gap < best.gap)) best = { origin: c, gap };
  }
  return { date: createdAt.slice(0, 10), origin: best?.origin ?? { kind: 'unknown' } };
}
