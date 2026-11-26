// GENERATED from packages/core/src/recipe-import/types.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** A recipe read from a page, in the shape the recipe editor needs. */
export interface ExtractedRecipe {
  title: string;
  /** The publisher or site name, else the page host. Null if neither is known. */
  sourceName: string | null;
  /** The page's own address, else the address that was fetched. */
  sourceUrl: string | null;
  /** The author's name when the page gives one. The editor has no field for it yet. */
  author: string | null;
  servings: number | null;
  /**
   * Prep plus cook time, or the total time when that is all the page has.
   * Pages do not split hands-on time from waiting time, so this errs on the
   * strict side. Unattended time is never filled in.
   */
  activeMinutes: number | null;
  /** One ingredient per entry, as written on the page. */
  ingredients: string[];
  /** One step per entry, in order. */
  steps: string[];
  /** Short plain sentences about what was missing or could not be read. */
  warnings: string[];
}

/** A parsed JSON value that is a plain object. */
export type JsonObject = Record<string, unknown>;
