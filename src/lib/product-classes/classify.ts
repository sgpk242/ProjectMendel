import Groq from 'groq-sdk';

import { MOLECULE_CLASSES, type MoleculeClass } from '@/lib/constants';
import { tokenBudget } from '@/lib/pipeline/compounds';

import { classPromptList, type ClassMap } from './tree';

/**
 * Place products and GRAS notice substances in the product class map (by
 * commercial end use), with a confidence that the item belongs on the map
 * (in its best class, or a closely related class the map should add). When
 * no class fits well, the model proposes a new class under an existing one.
 * For GRAS notices it also gives the substance's short product name and
 * molecule class (used when the notice's product is created).
 */

const MODEL = 'openai/gpt-oss-120b';

export type ClassifyItem = {
  /** Caller's key (GRN or product id); not sent to the model. */
  key: string;
  name: string;
  /** Other names (brands, synonyms). */
  otherNames?: string[];
  /** Intended use (notices) or description (products). */
  context?: string | null;
};

export type ProposedClass = { name: string; parentId: string; reason: string | null };

export type ClassResult = {
  /** Best first, at most 3, all in the map. Empty when nothing fits. */
  classIds: string[];
  /** 0–1: how sure the model is that the item belongs on the map (its first class, or the proposed one). */
  confidence: number;
  /** Notices only: the product's common name without host strain or process. */
  shortName: string | null;
  /** Notices only. */
  moleculeClass: MoleculeClass | null;
  proposedClass: ProposedClass | null;
  /** The item names a family of products ("probiotics", "fatty acids"), not one product. */
  isFamily: boolean;
};

export type ClassifyKind = 'notice' | 'product';

function systemPrompt(map: ClassMap, kind: ClassifyKind): string {
  const noticeFields =
    kind === 'notice'
      ? `
- "shortName": the product's common name, dropping host organisms, strains and process ("Recombinant αS1-casein from Bos taurus produced by Escherichia coli DSM 35603" → "αS1-casein"; "Rebaudioside M produced by enzymatic treatment of …" → "Rebaudioside M"). Keep a strain only when the organism itself is the product (probiotics: "Bifidobacterium longum subsp. infantis DSM 34606").
- "moleculeClass": one of ${MOLECULE_CLASSES.map((c) => `"${c}"`).join(', ')}.`
      : '';
  const what = kind === 'notice' ? 'FDA GRAS notice substances (with their intended use)' : 'biomanufactured products (with other names and a description)';
  return `You place ${what} in a product class map organized by commercial end use. The classes (id: path (examples) [note]):
${classPromptList(map)}

For each item, return:
- "classes": up to 3 class ids from the list above, best first. Use the most specific class that fits. A product can sit in several classes when it is sold into several end uses (an enzyme used in food and feed); list the main one first. Only ids from the list.
- "confidence": 0 to 1, how sure you are that the item belongs on this map: in the first class, or in a closely related class the map should add (then also give "proposed"). The map covers products made by microbial fermentation or enzymatic biocatalysis. Use 0.9+ only when the item plainly belongs (2'-fucosyllactose → hmos). Use 0.4–0.7 when it might belong but is ambiguous or too little is known. Use below 0.4 when it is not a biomanufactured product of this kind at all (a plant extract, a mineral, a chemically synthesized additive, a food made by conventional processing) or fits no class even loosely.
- "family": true when the item names a family of products rather than one product ("fatty acids", "probiotics", "protein ingredients", "enzymes"); false for one substance, strain, protein, enzyme or defined commercial ingredient ("palmitic acid", "Lactobacillus rhamnosus GG", "lactase", "galacto-oligosaccharides").
- "proposed": only when the item belongs near the map but no existing class fits it well (the map should add one): { "name": "<new class name, in the style of the list>", "parent": "<id of the existing class it belongs under>", "reason": "<one short sentence>" }. Otherwise null. "classes" still holds the closest existing classes.${noticeFields}

Return JSON: { "items": { "<n>": { "classes": ["<id>"], "confidence": 0.9, "family": false, "proposed": null${kind === 'notice' ? ', "shortName": "...", "moleculeClass": "..."' : ''} } } }, keyed by each item's "n". Respond with ONLY valid JSON.`;
}

/** Parse the model's reply: keys are the batch's item numbers ("1", "2", …). */
export function parseClassMapReply(text: string, count: number, map: ClassMap, kind: ClassifyKind): Map<number, ClassResult> {
  const result = new Map<number, ClassResult>();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return result;
  let parsed: { items?: Record<string, unknown> };
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return result;
  }
  const isClass = (id: unknown): id is string => typeof id === 'string' && map.byId.has(id) && id !== map.rootId;
  for (const [key, value] of Object.entries(parsed.items ?? {})) {
    const n = Number(key);
    if (!Number.isInteger(n) || n < 1 || n > count || !value || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const classIds = Array.isArray(v.classes) ? [...new Set(v.classes.filter(isClass))].slice(0, 3) : [];
    let proposedClass: ProposedClass | null = null;
    if (v.proposed && typeof v.proposed === 'object') {
      const p = v.proposed as Record<string, unknown>;
      const name = typeof p.name === 'string' ? p.name.trim().slice(0, 80) : '';
      const parentId = isClass(p.parent) || p.parent === map.rootId ? (p.parent as string) : (classIds[0] ? map.byId.get(classIds[0])!.parentId : null);
      if (name && parentId) {
        proposedClass = { name, parentId, reason: typeof p.reason === 'string' && p.reason.trim() ? p.reason.trim().slice(0, 300) : null };
      }
    }
    const raw = typeof v.confidence === 'number' ? v.confidence : Number(v.confidence);
    // Without a valid class or a proposed one there is nothing to be confident
    // about. A reply in percent (55) is read as 0.55; anything else above 1 is clamped.
    const confidence =
      (classIds.length === 0 && !proposedClass) || !Number.isFinite(raw)
        ? 0
        : Math.min(1, Math.max(0, raw >= 2 && raw <= 100 ? raw / 100 : raw));
    const shortName = kind === 'notice' && typeof v.shortName === 'string' && v.shortName.trim() ? v.shortName.trim().slice(0, 200) : null;
    const moleculeClass =
      kind === 'notice' && MOLECULE_CLASSES.includes(v.moleculeClass as MoleculeClass) ? (v.moleculeClass as MoleculeClass) : null;
    result.set(n, { classIds, confidence, shortName, moleculeClass, proposedClass, isFamily: v.family === true });
  }
  return result;
}

/** Tokens per item in the reply. */
const REPLY_TOKENS: Record<ClassifyKind, number> = { notice: 125, product: 65 };
const CHARS_PER_TOKEN = 3;
const PROMPT_OVERHEAD_TOKENS = 600;
const MAX_ITEMS_PER_CALL = 20;

export type Complete = (system: string, user: string, maxTokens: number) => Promise<string>;

/**
 * Classify items in as few Groq calls as fit the per-minute token limit
 * (`GROQ_TPM_LIMIT`). Items whose batch reply can't be parsed are left out
 * of the result.
 */
export async function classifyIntoClasses(
  items: ClassifyItem[],
  map: ClassMap,
  kind: ClassifyKind,
  complete: Complete = groqComplete,
): Promise<Map<string, ClassResult>> {
  const result = new Map<string, ClassResult>();
  if (items.length === 0) return result;

  const system = systemPrompt(map, kind);
  const itemJson = (item: ClassifyItem, n: number) =>
    JSON.stringify({
      n,
      name: item.name.slice(0, 300),
      ...(item.otherNames?.length ? { otherNames: item.otherNames.slice(0, 5) } : {}),
      ...(item.context ? { [kind === 'notice' ? 'intendedUse' : 'description']: item.context.slice(0, 250) } : {}),
    });

  const budget = tokenBudget();
  const perRequest = Math.floor(budget.maxTokens / 0.4); // tokenBudget's whole-request share
  const available = perRequest - PROMPT_OVERHEAD_TOKENS - Math.ceil(system.length / CHARS_PER_TOKEN);

  const batches: ClassifyItem[][] = [];
  let batch: ClassifyItem[] = [];
  let used = 0;
  for (const item of items) {
    const cost = Math.ceil(itemJson(item, 99).length / CHARS_PER_TOKEN) + REPLY_TOKENS[kind] * 2;
    if (batch.length > 0 && (used + cost > available || batch.length >= MAX_ITEMS_PER_CALL)) {
      batches.push(batch);
      batch = [];
      used = 0;
    }
    batch.push(item);
    used += cost;
  }
  if (batch.length > 0) batches.push(batch);

  for (const b of batches) {
    const user = `Items:\n[${b.map((item, i) => itemJson(item, i + 1)).join(',\n')}]`;
    const maxTokens = Math.min(budget.maxTokens, 200 + b.length * REPLY_TOKENS[kind] * 2);
    const reply = await complete(system, user, maxTokens);
    for (const [n, r] of parseClassMapReply(reply, b.length, map, kind)) result.set(b[n - 1].key, r);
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
