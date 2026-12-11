import { normalizeCompanyName } from '@/lib/companies';

/**
 * The company behind a GRAS notifier: agent parts ("c/o AIBMR", "on behalf
 * of …", "represented by …") and trailing addresses dropped.
 */
export function notifierCompanyName(raw: string | null): string | null {
  if (!raw) return null;
  const name = raw
    .replace(/\s+/g, ' ')
    .split(/\s*(?:,\s*)?\b(?:c\/o|care of|on behalf of|represented by|through its agent|via)\b/i)[0]
    .replace(/[,;:\s]+$/, '')
    .trim();
  return name.length >= 2 ? name : null;
}

/**
 * Regional subsidiaries and divisions a notifier often files under
 * ("Novozymes North America Inc.", "Cataya Bio (Shanghai) Co., Ltd."): the
 * parent's name is tried too.
 */
const REGION_SUFFIX =
  /\s+(?:north america|south america|latin america|americas?|usa|u\.s\.a\.?|us|u\.s\.?|europe|emea|asia(?: pacific)?|apac|china|japan|india|international|global|canada|uk)$/i;

/** Keys to look the notifier up by in `companies.name_normalized`, most specific first. */
export function notifierCompanyKeys(name: string): string[] {
  const keys: string[] = [];
  const add = (value: string) => {
    const key = normalizeCompanyName(value);
    if (key.length >= 2 && !keys.includes(key)) keys.push(key);
  };
  add(name);
  const withoutParens = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  add(withoutParens);
  // Strip the legal suffix first, then a trailing region, then the suffix again.
  let base = normalizeCompanyName(withoutParens);
  for (let i = 0; i < 2; i++) {
    const next = base.replace(REGION_SUFFIX, '').trim();
    if (next === base) break;
    base = next;
    add(base);
  }
  return keys;
}
