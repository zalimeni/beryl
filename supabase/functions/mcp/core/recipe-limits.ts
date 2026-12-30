// GENERATED from packages/core/src/recipes/limits.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The limits on a recipe's fields. The editor's form checks
// (apps/web/lib/recipes/validate.ts) and the connector's recipe tools use
// this one copy.

export const RECIPE_LIMITS = {
  title: 200,
  sourceName: 200,
  sourceUrl: 2000,
  notes: 10_000,
  ingredientsText: 20_000,
  ingredientLines: 300,
  stepsText: 20_000,
  servings: 1000,
  minutes: 10_080,
  tagsText: 1000,
  coursesText: 200,
  buyAsText: 40_000,
} as const;
