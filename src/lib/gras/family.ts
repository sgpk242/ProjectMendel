import Groq from 'groq-sdk';

import { MOLECULE_CLASSES, type MoleculeClass } from '@/lib/constants';
import { tokenBudget } from '@/lib/pipeline/compounds';

/**
 * Which product family a GRAS substance belongs to, and whether that family
 * holds any of the user's rated products: 3-fucosyllactose fits when you
 * track 2'-fucosyllactose (both human milk oligosaccharides). Also gives the
 * substance's short product name ("αS1-casein" for "Recombinant αS1-casein
 * from Bos taurus produced by Escherichia coli DSM 35603") and molecule class.
 */

const MODEL = 'openai/gpt-oss-120b';

export type FamilyNotice = { grn: number; substance: string; intendedUse: string | null };
export type TrackedProduct = { id: string; name: string; moleculeClass: MoleculeClass | null };

export type FamilyResult = {
  /** The product's common name, without host strain or process. */
  shortName: string;
  moleculeClass: MoleculeClass | null;
  /** The product family, e.g. "human milk oligosaccharides"; null when unclear. */
  family: string | null;
  /** Rated products in the same family. Empty: not a family you track. */
  trackedProductIds: string[];
};

const SYSTEM_PROMPT = `You place FDA GRAS notice substances into product families and compare them with a list of tracked products.

A product family is a group of interchangeable or closely related commercial ingredients, at about this level: "human milk oligosaccharides", "steviol glycosides", "sweet proteins", "rare sugars", "milk proteins (recombinant or not)", "egg proteins", "omega-3 algal oils", "carotenoids", "probiotic bacteria", "food enzymes (amylases, proteases…)", "mycoprotein / fungal biomass", "plant protein ingredients". Two products are in the same family when one could compete with or substitute for the other in the same applications. Same molecule class alone is NOT enough (two unrelated proteins are not one family).

For each notice (grn, substance, intended use), return:
- "shortName": the product's common name, dropping host organisms, strains and process ("Recombinant αS1-casein from Bos taurus produced by Escherichia coli DSM 35603" → "αS1-casein"; "Rebaudioside M produced by enzymatic treatment of …" → "Rebaudioside M"). Keep a strain only when the organism itself is the product (probiotics: "Bifidobacterium longum subsp. infantis DSM 34606").
- "moleculeClass": one of ${MOLECULE_CLASSES.map((c) => `"${c}"`).join(', ')}.
- "family": the product family, or null if unclear.
- "tracked": ids of tracked products in the SAME family (empty array if none).

Return JSON: { "notices": { "<grn>": { "shortName": "...", "moleculeClass": "...", "family": "...", "tracked": ["<id>"] } } }. Respond with ONLY valid JSON.`;

/** Parse the model's reply, keeping only known GRNs, classes and product ids. */
export function parseFamilyReply(text: string, grns: number[], productIds: string[]): Map<number, FamilyResult> {
  const result = new Map<number, FamilyResult>();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return result;
  let parsed: { notices?: Record<string, unknown> };
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return result;
  }
  const knownGrns = new Set(grns);
  const knownIds = new Set(productIds);
  for (const [key, value] of Object.entries(parsed.notices ?? {})) {
    const grn = Number(key);
    if (!knownGrns.has(grn) || !value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const shortName = typeof v.shortName === 'string' ? v.shortName.trim() : '';
    if (!shortName) continue;
    result.set(grn, {
      shortName: shortName.slice(0, 200),
      moleculeClass: MOLECULE_CLASSES.includes(v.moleculeClass as MoleculeClass) ? (v.moleculeClass as MoleculeClass) : null,
      family: typeof v.family === 'string' && v.family.trim() ? v.family.trim().slice(0, 120) : null,
      trackedProductIds: Array.isArray(v.tracked)
        ? [...new Set(v.tracked.filter((id): id is string => typeof id === 'string' && knownIds.has(id)))]
        : [],
    });
  }
  return result;
}

/** At most this many tracked products are sent; the highest-rated first. */
const MAX_TRACKED = 150;
/** Tokens per notice in the reply (JSON for one notice). */
const REPLY_TOKENS_PER_NOTICE = 90;
const CHARS_PER_TOKEN = 3;
const PROMPT_TOKENS = 700;

/**
 * Classify notices in as few Groq calls as fit the account's per-minute
 * token limit (`GROQ_TPM_LIMIT`). A batch whose reply can't be parsed
 * leaves its notices out of the result (they count as "not tracked").
 */
export async function classifyFamilies(
  notices: FamilyNotice[],
  tracked: TrackedProduct[],
  complete: (system: string, user: string, maxTokens: number) => Promise<string> = groqComplete,
): Promise<Map<number, FamilyResult>> {
  const result = new Map<number, FamilyResult>();
  if (notices.length === 0) return result;

  const products = tracked.slice(0, MAX_TRACKED).map((p) => ({ id: p.id, name: p.name, class: p.moleculeClass }));
  const productsJson = JSON.stringify(products);
  const noticeJson = (n: FamilyNotice) =>
    JSON.stringify({ grn: n.grn, substance: n.substance.slice(0, 300), intendedUse: (n.intendedUse ?? '').slice(0, 250) });

  const budget = tokenBudget();
  const perRequest = Math.floor(budget.maxTokens / 0.4); // tokenBudget's whole-request share
  const available = perRequest - PROMPT_TOKENS - Math.ceil(productsJson.length / CHARS_PER_TOKEN);

  const batches: FamilyNotice[][] = [];
  let batch: FamilyNotice[] = [];
  let used = 0;
  for (const notice of notices) {
    const cost = Math.ceil(noticeJson(notice).length / CHARS_PER_TOKEN) + REPLY_TOKENS_PER_NOTICE;
    if (batch.length > 0 && (used + cost > available || batch.length >= 15)) {
      batches.push(batch);
      batch = [];
      used = 0;
    }
    batch.push(notice);
    used += cost;
  }
  if (batch.length > 0) batches.push(batch);

  for (const b of batches) {
    const user = `Tracked products:\n${productsJson}\n\nGRAS notices:\n[${b.map(noticeJson).join(',\n')}]`;
    const maxTokens = Math.min(budget.maxTokens, 200 + b.length * REPLY_TOKENS_PER_NOTICE * 2);
    const reply = await complete(SYSTEM_PROMPT, user, maxTokens);
    for (const [grn, r] of parseFamilyReply(
      reply,
      b.map((n) => n.grn),
      products.map((p) => p.id),
    )) {
      result.set(grn, r);
    }
  }
  return result;
}

async function groqComplete(system: string, user: string, maxTokens: number): Promise<string> {
  const client = new Groq({ maxRetries: 6, timeout: 120_000 });
  const response = await client.chat.completions.create({
    model: MODEL,
    max_tokens: maxTokens,
    reasoning_effort: 'low',
    temperature: 0,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  return response.choices[0]?.message?.content ?? '';
}
