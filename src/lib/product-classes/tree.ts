import baseTree from './tree.json';

/**
 * The product class map: a tree of biomanufactured products by end use.
 * The base tree is `tree.json` (versioned with the code); classes the user
 * added from the GRAS review queue (`product_class_additions`) are merged
 * in under their parent. Pure functions only.
 */

export type ClassTreeNode = {
  id: string;
  name: string;
  children?: ClassTreeNode[];
  examples?: string[];
  note?: string;
  see_also?: string[];
};

export type ClassTreeFile = { schema_version: number; description: string; tree: ClassTreeNode };

export type ClassAddition = {
  classId: string;
  parentId: string;
  name: string;
  examples: string[];
  note: string | null;
  createdAt: string | null;
};

export type ProductClass = {
  id: string;
  name: string;
  parentId: string | null;
  /** Ancestor ids, root first (the root itself excluded). */
  ancestorIds: string[];
  /** Names from the end-use branch down to this class. */
  path: string[];
  /** 0 = the root, 1 = an end-use branch, … */
  depth: number;
  childIds: string[];
  examples: string[];
  note: string | null;
  seeAlso: string[];
  /** Added by the user, not in tree.json. */
  added: boolean;
  addedAt: string | null;
};

export type ClassMap = {
  rootId: string;
  byId: Map<string, ProductClass>;
  /** Every class except the root, in tree order (depth-first). */
  list: ProductClass[];
};

export const BASE_TREE = baseTree as ClassTreeFile;

/** Below this confidence a GRAS notice goes to review; a product class shows as "(uncertain)". */
export const CLASS_CONFIDENCE_THRESHOLD = 0.7;

export function flattenTree(tree: ClassTreeNode, additions: ClassAddition[] = []): ClassMap {
  const byId = new Map<string, ProductClass>();

  const visit = (node: ClassTreeNode, parent: ProductClass | null) => {
    if (byId.has(node.id)) return;
    const cls: ProductClass = {
      id: node.id,
      name: node.name,
      parentId: parent?.id ?? null,
      ancestorIds: parent ? [...parent.ancestorIds, ...(parent.depth > 0 ? [parent.id] : [])] : [],
      path: parent && parent.depth > 0 ? [...parent.path, node.name] : parent ? [node.name] : [],
      depth: parent ? parent.depth + 1 : 0,
      childIds: [],
      examples: node.examples ?? [],
      note: node.note ?? null,
      seeAlso: node.see_also ?? [],
      added: false,
      addedAt: null,
    };
    byId.set(cls.id, cls);
    parent?.childIds.push(cls.id);
    for (const child of node.children ?? []) visit(child, cls);
  };
  visit(tree, null);

  // Additions may sit under other additions: attach in passes until none fit.
  let pending = additions.filter((a) => !byId.has(a.classId));
  while (pending.length > 0) {
    const next: ClassAddition[] = [];
    for (const a of pending) {
      const parent = byId.get(a.parentId);
      if (!parent) {
        next.push(a);
        continue;
      }
      const cls: ProductClass = {
        id: a.classId,
        name: a.name,
        parentId: parent.id,
        ancestorIds: parent.depth > 0 ? [...parent.ancestorIds, parent.id] : [],
        path: parent.depth > 0 ? [...parent.path, a.name] : [a.name],
        depth: parent.depth + 1,
        childIds: [],
        examples: a.examples,
        note: a.note,
        seeAlso: [],
        added: true,
        addedAt: a.createdAt,
      };
      byId.set(cls.id, cls);
      parent.childIds.push(cls.id);
    }
    if (next.length === pending.length) break; // parents that don't exist: dropped
    pending = next;
  }

  const list: ProductClass[] = [];
  const walk = (id: string) => {
    const cls = byId.get(id)!;
    if (cls.depth > 0) list.push(cls);
    for (const child of cls.childIds) walk(child);
  };
  walk(tree.id);
  return { rootId: tree.id, byId, list };
}

/** The base tree plus the user's additions. */
export function buildClassMap(additions: ClassAddition[] = []): ClassMap {
  return flattenTree(BASE_TREE.tree, additions);
}

/** The class and every class under it. */
export function descendantIds(map: ClassMap, id: string): string[] {
  const out: string[] = [];
  const walk = (cid: string) => {
    const cls = map.byId.get(cid);
    if (!cls) return;
    out.push(cid);
    for (const child of cls.childIds) walk(child);
  };
  walk(id);
  return out;
}

/** The watched class that covers `classId`: the class itself or its nearest watched ancestor. */
export function watchedBy(map: ClassMap, classId: string | null, watched: Set<string>): string | null {
  if (!classId) return null;
  const cls = map.byId.get(classId);
  if (!cls) return null;
  if (watched.has(cls.id)) return cls.id;
  for (const id of [...cls.ancestorIds].reverse()) if (watched.has(id)) return id;
  return null;
}

export function isWatched(map: ClassMap, classId: string | null, watched: Set<string>): boolean {
  return watchedBy(map, classId, watched) !== null;
}

/** "Infant & Medical Nutrition › Human Milk Oligosaccharides" (branch omitted unless the class is one). */
export function classLabel(map: ClassMap, classId: string, { full = false } = {}): string {
  const cls = map.byId.get(classId);
  if (!cls) return classId;
  const path = full || cls.path.length <= 2 ? cls.path : cls.path.slice(-2);
  return path.join(' › ');
}

/** One line per class for a prompt: `hmos: Food, Beverage & Nutrition › … › Human Milk Oligosaccharides (2'-FL, 3-FL, …)`. */
export function classPromptList(map: ClassMap): string {
  return map.list
    .map((c) => {
      const examples = c.examples.length ? ` (${c.examples.slice(0, 6).join(', ')})` : '';
      const note = c.note ? ` [${c.note}]` : '';
      return `${c.id}: ${c.path.join(' › ')}${examples}${note}`;
    })
    .join('\n');
}

/** A new class id from its name, unique among `existing`: "Bacteriocins" → "bacteriocins", then "bacteriocins_2". */
export function slugifyClassId(name: string, existing: Set<string>): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50) || 'class';
  if (!existing.has(base)) return base;
  for (let i = 2; ; i++) if (!existing.has(`${base}_${i}`)) return `${base}_${i}`;
}

/**
 * Distinct items per class, each class counting its sub-classes too (an item
 * in two sibling classes counts once on their parent). `assignments` maps a
 * class id to the items placed directly in it.
 */
export function rollupCounts(map: ClassMap, assignments: Map<string, Set<string>>): Map<string, number> {
  const sets = new Map<string, Set<string>>();
  const collect = (id: string): Set<string> => {
    const cls = map.byId.get(id)!;
    const set = new Set(assignments.get(id) ?? []);
    for (const child of cls.childIds) for (const item of collect(child)) set.add(item);
    sets.set(id, set);
    return set;
  };
  collect(map.rootId);
  return new Map([...sets].map(([id, set]) => [id, set.size]));
}

/**
 * Classes to show for a search: those whose name, examples or note match,
 * their ancestors (so the match sits in its branch) and their sub-classes.
 * Null when the query is empty (show everything).
 */
export function searchClasses(map: ClassMap, query: string): Set<string> | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const visible = new Set<string>();
  for (const cls of map.list) {
    const hay = [cls.name, ...cls.examples, cls.note ?? ''].join(' ').toLowerCase();
    if (!hay.includes(q)) continue;
    for (const id of cls.ancestorIds) visible.add(id);
    for (const id of descendantIds(map, cls.id)) visible.add(id);
  }
  return visible;
}
