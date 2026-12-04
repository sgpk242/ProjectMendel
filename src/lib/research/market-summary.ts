/**
 * The market summary shown on a product page: the range across recent
 * estimates (never an average, since report firms define markets
 * differently), growth-rate range, and the regions most often named.
 */

export type EstimateRow = {
  scope: 'product' | 'category';
  scope_label: string | null;
  published_year: number | null;
  base_year: number | null;
  base_value_usd_m: number | null;
  forecast_year: number | null;
  forecast_value_usd_m: number | null;
  cagr_pct: number | null;
  geographies: string[];
  largest_region: string | null;
};

export type Range = { min: number; max: number };

export type MarketSummary = {
  /** Category-level figures: the label of the parent category, else null. */
  categoryLabel: string | null;
  /** Estimates the summary is built from. */
  count: number;
  current: Range | null;
  currentYears: Range | null;
  forecast: Range | null;
  forecastYears: Range | null;
  cagr: Range | null;
  /** Regions named across estimates, most often first. */
  regions: string[];
  /** The region most often named as largest. */
  largestRegion: string | null;
};

/** How many years back an estimate still counts as recent. */
const RECENT_YEARS = 3;

function range(values: (number | null)[]): Range | null {
  const nums = values.filter((v): v is number => v !== null);
  return nums.length > 0 ? { min: Math.min(...nums), max: Math.max(...nums) } : null;
}

function mostCommon(values: string[]): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key) continue;
    const entry = counts.get(key) ?? { label: value.trim(), n: 0 };
    entry.n++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).map((e) => e.label);
}

/**
 * Summarize a product's estimates. Product-level estimates are used when
 * there are any, else category-level ones. Within those, estimates
 * published (or based) in the last `RECENT_YEARS` years are preferred.
 * Null when there are no estimates.
 */
export function summarizeMarket(estimates: EstimateRow[], currentYear = new Date().getUTCFullYear()): MarketSummary | null {
  const product = estimates.filter((e) => e.scope === 'product');
  const scoped = product.length > 0 ? product : estimates.filter((e) => e.scope === 'category');
  if (scoped.length === 0) return null;

  const yearOf = (e: EstimateRow) => e.published_year ?? e.base_year;
  const recent = scoped.filter((e) => {
    const y = yearOf(e);
    return y !== null && y >= currentYear - RECENT_YEARS;
  });
  const used = recent.length > 0 ? recent : scoped;

  const withCurrent = used.filter((e) => e.base_value_usd_m !== null);
  const withForecast = used.filter((e) => e.forecast_value_usd_m !== null);

  return {
    categoryLabel: product.length > 0 ? null : (scoped.find((e) => e.scope_label)?.scope_label ?? 'parent category'),
    count: used.length,
    current: range(withCurrent.map((e) => e.base_value_usd_m)),
    currentYears: range(withCurrent.map((e) => e.base_year)),
    forecast: range(withForecast.map((e) => e.forecast_value_usd_m)),
    forecastYears: range(withForecast.map((e) => e.forecast_year)),
    cagr: range(used.map((e) => e.cagr_pct)),
    regions: mostCommon(used.flatMap((e) => e.geographies)),
    largestRegion: mostCommon(used.map((e) => e.largest_region ?? '').filter(Boolean))[0] ?? null,
  };
}

/** "$850M", "$1.2B", "$0.4M". */
export function formatUsdM(value: number): string {
  if (value >= 1000) return `$${trim(value / 1000)}B`;
  return `$${trim(value)}M`;
}

/** "$850M–$1.2B", or one value when min = max. */
export function formatUsdRange(r: Range): string {
  return r.min === r.max ? formatUsdM(r.min) : `${formatUsdM(r.min)}–${formatUsdM(r.max)}`;
}

/** "2024–2025" or "2024". */
export function formatYears(r: Range): string {
  return r.min === r.max ? String(r.min) : `${r.min}–${r.max}`;
}

/** "6–9%" or "7.5%". */
export function formatPctRange(r: Range): string {
  return r.min === r.max ? `${trim(r.min)}%` : `${trim(r.min)}–${trim(r.max)}%`;
}

function trim(value: number): string {
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return String(rounded);
}
