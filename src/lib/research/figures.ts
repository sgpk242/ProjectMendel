/**
 * Checking market-size figures against the page they came from. The model
 * reads "USD 236 million" and can return 236 with the unit "billion"; a
 * quote check on the sentence's opening words doesn't catch that. So a
 * figure's unit is taken from how the page itself writes that number, and
 * a figure the page doesn't contain is dropped.
 */

export const MONEY_UNITS = ['thousand', 'million', 'billion', 'trillion'] as const;
export type MoneyUnit = (typeof MONEY_UNITS)[number];

export const UNIT_TO_MILLIONS: Record<MoneyUnit, number> = {
  thousand: 0.001,
  million: 1,
  billion: 1000,
  trillion: 1_000_000,
};

const UNIT_WORDS: Record<string, MoneyUnit> = {
  thousand: 'thousand',
  k: 'thousand',
  million: 'million',
  millions: 'million',
  mn: 'million',
  mln: 'million',
  mm: 'million',
  m: 'million',
  billion: 'billion',
  billions: 'billion',
  bn: 'billion',
  b: 'billion',
  trillion: 'trillion',
  tn: 'trillion',
};

/** A model's unit word ("Million", "bn") as a MoneyUnit, or null. */
export function toMoneyUnit(value: unknown): MoneyUnit | null {
  return typeof value === 'string' ? (UNIT_WORDS[value.trim().toLowerCase()] ?? null) : null;
}

function escapeDigits(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const [int, frac = ''] = String(value).split('.');
  // Thousands separators are optional: 1200 matches "1200" and "1,200".
  const groups: string[] = [];
  for (let end = int.length; end > 0; end -= 3) groups.unshift(int.slice(Math.max(0, end - 3), end));
  const intPattern = groups.join(',?');
  // Trailing zeros are optional: 236 matches "236" and "236.0"; 12.5 matches "12.50".
  const fracPattern = frac ? `\\.${frac}0*` : '(?:\\.0+)?';
  return `(?<![\\d.,])${intPattern}${fracPattern}(?![\\d])`;
}

/** The units the page writes next to this number ("236 million", "$236M", "236 bn"). */
export function unitsOnPage(value: number, pageText: string): MoneyUnit[] {
  const number = escapeDigits(value);
  if (!number) return [];
  const re = new RegExp(`${number}\\s*-?\\s*([a-z]+)\\b`, 'gi');
  const units = new Set<MoneyUnit>();
  for (const match of pageText.matchAll(re)) {
    const unit = UNIT_WORDS[match[1].toLowerCase()];
    if (unit) units.add(unit);
  }
  return [...units];
}

/**
 * The unit to use for a figure, judged by the page: the model's unit when
 * the page writes the number that way; otherwise the page's own unit when it
 * writes the number with exactly one; otherwise null (the figure isn't on
 * the page, or is ambiguous), and the caller drops it.
 */
export function resolveUnit(value: number, modelUnit: MoneyUnit | null, pageText: string): MoneyUnit | null {
  const units = unitsOnPage(value, pageText);
  if (modelUnit && units.includes(modelUnit)) return modelUnit;
  return units.length === 1 ? units[0] : null;
}

/** True when the page writes this percentage ("15.3%", "15.3 percent"). */
export function percentOnPage(value: number, pageText: string): boolean {
  const number = escapeDigits(Math.abs(value));
  if (!number) return false;
  return new RegExp(`${number}\\s*(?:%|percent|per cent)`, 'i').test(pageText);
}
