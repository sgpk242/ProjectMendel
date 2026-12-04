import {
  APPLICATION_CATEGORIES,
  APPLICATION_CATEGORY_LABELS,
  COMPANY_ROLES,
  COMPANY_ROLE_DEFINITIONS,
  type ApplicationCategory,
  type CompanyRole,
} from '@/lib/constants';

import { parseJsonReply, quoteOnPage } from './page-reader';

/**
 * What one web page says about a product's market: size estimates,
 * companies (suppliers, buyers, developers) and applications. One Groq call
 * per page extracts all three; every item must quote the page.
 */

export const RESEARCH_PROMPT = `You read one web page for an analyst researching the commercial market for a biomanufactured product. Extract ONLY what this page states about the subject named in the task — never general knowledge.

Return JSON: { "estimates": [...], "companies": [...], "applications": [...] }

1. "estimates": market size figures for the subject. Each:
   { "publisher": string|null (the research firm or outlet), "publishedYear": number|null, "baseYear": number|null, "baseValue": number|null, "forecastYear": number|null, "forecastValue": number|null, "unit": "thousand"|"million"|"billion", "currency": ISO code e.g. "USD", "cagrPct": number|null (growth rate in percent per year), "geographies": string[] (regions or countries named as main markets), "largestRegion": string|null, "quote": string }
2. "companies": companies the page names as making or selling the subject, buying or using it, or developing it. Each:
   { "name": string, "role": one of ${COMPANY_ROLES.map((r) => `"${r}" (${COMPANY_ROLE_DEFINITIONS[r]})`).join('; ')}, "detail": string|null (a few words, e.g. "offtake agreement for 2027 launch"), "quote": string }
3. "applications": what the subject is used for. Each:
   { "category": one of ${APPLICATION_CATEGORIES.map((c) => `"${c}" (${APPLICATION_CATEGORY_LABELS[c]})`).join(', ')}, "application": string (a short phrase, e.g. "sugar reduction in soft drinks"), "quote": string }

Every item needs "quote": a sentence copied exactly from the page that supports it. Use empty arrays when the page says nothing. Respond with ONLY valid JSON.`;

export type EstimateDraft = {
  publisher: string | null;
  publishedYear: number | null;
  baseYear: number | null;
  baseValueUsdM: number | null;
  forecastYear: number | null;
  forecastValueUsdM: number | null;
  cagrPct: number | null;
  currency: string | null;
  valueOriginal: string | null;
  geographies: string[];
  largestRegion: string | null;
  evidenceUrl: string;
  quote: string;
};

export type CompanyDraft = {
  name: string;
  role: CompanyRole;
  detail: string | null;
  evidenceUrl: string;
  quote: string;
};

export type ApplicationDraft = {
  category: ApplicationCategory;
  application: string;
  evidenceUrl: string;
  quote: string;
};

export type PageFindings = {
  estimates: EstimateDraft[];
  companies: CompanyDraft[];
  applications: ApplicationDraft[];
};

const UNIT_TO_MILLIONS: Record<string, number> = { thousand: 0.001, million: 1, billion: 1000 };

function str(value: unknown, max = 300): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function year(value: unknown): number | null {
  const n = num(value);
  return n !== null && Number.isInteger(n) && n >= 1990 && n <= 2060 ? n : null;
}

function items(parsed: Record<string, unknown> | null, key: string): Record<string, unknown>[] {
  const list = parsed?.[key];
  return Array.isArray(list)
    ? list.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    : [];
}

/** One estimate, or null when it has no usable figure. */
function toEstimate(raw: Record<string, unknown>, url: string, quote: string): EstimateDraft | null {
  const currency = str(raw.currency, 8)?.toUpperCase() ?? null;
  const unitFactor = UNIT_TO_MILLIONS[String(raw.unit ?? '').toLowerCase()] ?? null;
  const baseValue = num(raw.baseValue);
  const forecastValue = num(raw.forecastValue);
  const cagr = num(raw.cagrPct);
  const cagrPct = cagr !== null && cagr > -50 && cagr < 200 ? cagr : null;

  const positive = (v: number | null) => (v !== null && v > 0 ? v : null);
  const toUsdM = (v: number | null) =>
    currency === 'USD' && unitFactor !== null && positive(v) !== null ? Math.round(v! * unitFactor * 1000) / 1000 : null;

  const baseValueUsdM = toUsdM(baseValue);
  const forecastValueUsdM = toUsdM(forecastValue);
  if (positive(baseValue) === null && positive(forecastValue) === null && cagrPct === null) return null;

  const written = (v: number | null) => (positive(v) !== null ? `${currency ?? ''} ${v} ${raw.unit ?? ''}`.trim() : null);
  return {
    publisher: str(raw.publisher, 120),
    publishedYear: year(raw.publishedYear),
    baseYear: year(raw.baseYear),
    baseValueUsdM,
    forecastYear: year(raw.forecastYear),
    forecastValueUsdM,
    cagrPct,
    currency,
    valueOriginal: [written(baseValue), written(forecastValue)].filter(Boolean).join(' → ') || null,
    geographies: Array.isArray(raw.geographies)
      ? [...new Set(raw.geographies.map((g) => str(g, 60)).filter((g): g is string => g !== null))].slice(0, 10)
      : [],
    largestRegion: str(raw.largestRegion, 60),
    evidenceUrl: url,
    quote,
  };
}

/**
 * Parse a research reply for one page. Items whose quote isn't on the page,
 * or with unknown roles / categories, are dropped.
 */
export function parseResearchReply(reply: string, pageText: string, url: string): PageFindings {
  const parsed = parseJsonReply(reply);
  const findings: PageFindings = { estimates: [], companies: [], applications: [] };

  for (const raw of items(parsed, 'estimates')) {
    if (!quoteOnPage(raw.quote, pageText)) continue;
    const estimate = toEstimate(raw, url, String(raw.quote).slice(0, 500));
    if (estimate) findings.estimates.push(estimate);
  }

  for (const raw of items(parsed, 'companies')) {
    const name = str(raw.name, 120);
    if (!name || !COMPANY_ROLES.includes(raw.role as CompanyRole) || !quoteOnPage(raw.quote, pageText)) continue;
    findings.companies.push({
      name,
      role: raw.role as CompanyRole,
      detail: str(raw.detail, 200),
      evidenceUrl: url,
      quote: String(raw.quote).slice(0, 500),
    });
  }

  for (const raw of items(parsed, 'applications')) {
    const application = str(raw.application, 120);
    if (
      !application ||
      !APPLICATION_CATEGORIES.includes(raw.category as ApplicationCategory) ||
      !quoteOnPage(raw.quote, pageText)
    ) {
      continue;
    }
    findings.applications.push({
      category: raw.category as ApplicationCategory,
      application,
      evidenceUrl: url,
      quote: String(raw.quote).slice(0, 500),
    });
  }

  return findings;
}

/** The parent-category reply: `{ "category": "high-intensity sweeteners" }`. */
export function parseCategoryReply(reply: string): string | null {
  return str(parseJsonReply(reply)?.category, 80);
}
