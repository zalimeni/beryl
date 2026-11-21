// GENERATED from packages/core/src/recipe-import/find-recipe.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Find the schema.org Recipe node in parsed JSON-LD.

import { hasType, isObject, own } from './json.ts';
import type { JsonObject } from './import-types.ts';

const MAX_DEPTH = 8;
const MAX_NODES = 5000;

/** Nodes by `@id`, so a reference such as `{"@id": "#org"}` can be followed. */
export type IdIndex = ReadonlyMap<string, JsonObject>;

/** What a walk over the page's JSON-LD found. */
export interface Graph {
  index: IdIndex;
  /** Every object node the walk reached, in page order. */
  nodes: JsonObject[];
}

/** Index every node that has an `@id` and more than the id itself. */
export function indexById(roots: readonly unknown[]): IdIndex {
  return walkGraph(roots).index;
}

/** Walk the JSON-LD once, to a fixed depth and node count. */
export function walkGraph(roots: readonly unknown[]): Graph {
  const index = new Map<string, JsonObject>();
  const nodes: JsonObject[] = [];
  let visited = 0;
  const walk = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH || visited > MAX_NODES) return;
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
    } else if (isObject(value)) {
      nodes.push(value);
      const id = own(value, '@id');
      if (typeof id === 'string' && Object.keys(value).length > 1 && !index.has(id)) {
        index.set(id, value);
      }
      for (const child of Object.values(value)) {
        if (typeof child === 'object' && child !== null) walk(child, depth + 1);
      }
    }
  };
  for (const root of roots) walk(root, 0);
  return { index, nodes };
}

/** Follow a bare `{"@id": ...}` reference. Other values come back unchanged. */
export function resolveRef(value: unknown, index: IdIndex): unknown {
  if (!isObject(value)) return value;
  const id = own(value, '@id');
  if (typeof id === 'string' && Object.keys(value).length === 1) return index.get(id) ?? value;
  return value;
}

/**
 * Every Recipe node, in page order. It looks at top-level values and arrays,
 * `@graph`, `mainEntity`, and `mainEntityOfPage`. `@type` may be a string or
 * a list.
 */
export function findRecipeNodes(roots: readonly unknown[], index: IdIndex): JsonObject[] {
  const found: JsonObject[] = [];
  const seen = new Set<object>();

  const visit = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    const node = resolveRef(value, index);
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (hasType(node, 'Recipe')) found.push(node);
    visit(own(node, '@graph'), depth + 1);
    visit(own(node, 'mainEntity'), depth + 1);
    visit(own(node, 'mainEntityOfPage'), depth + 1);
  };

  for (const root of roots) visit(root, 0);
  return found;
}
