// GENERATED from packages/core/src/recipe-import/json.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import type { JsonObject } from './import-types.ts';

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a property only if the object has it itself. Page JSON is hostile, so
 * nothing is read from the prototype chain. (`JSON.parse` makes a key such as
 * `__proto__` a plain own property, and this keeps it from meaning more.)
 */
export function own(node: JsonObject, key: string): unknown {
  return Object.hasOwn(node, key) ? node[key] : undefined;
}

/** True when the node's `@type` is `type`, or a list that holds it. */
export function hasType(node: JsonObject, type: string): boolean {
  const raw = own(node, '@type');
  const types = Array.isArray(raw) ? raw : [raw];
  return types.some((entry) => {
    if (typeof entry !== 'string') return false;
    // Accept "Recipe", "schema:Recipe", and "https://schema.org/Recipe".
    return entry.split(/[/:#]/).pop() === type;
  });
}
