// The Edge Functions run in Deno and are deployed from supabase/functions
// only, so they cannot import @beryl/core as a package. Each imports a copy
// of the few files it needs instead. This file says which files go to which
// function, and how each copy differs from its source: a header, and import
// paths that Deno can resolve (explicit `.ts`, all files in one folder).
// Pure. `cli.ts` writes the copies, and `vendor.test.ts` fails when a copy
// is out of date.

export interface VendoredFile {
  /** Relative to packages/core/src. */
  readonly source: string;
  /** The copy's file name in the target folder. */
  readonly copy: string;
}

export interface VendorTarget {
  /** Where the copies live, relative to the repository root. */
  readonly dir: string;
  readonly files: readonly VendoredFile[];
}

/** The grocery-sync function's copies. */
const GROCERY_SYNC: VendorTarget = {
  dir: 'supabase/functions/grocery-sync/core',
  files: [
    { source: 'recipe-import/html-text.ts', copy: 'html-text.ts' },
    { source: 'groceries/snapshot.ts', copy: 'snapshot.ts' },
    { source: 'groceries/summary.ts', copy: 'summary.ts' },
    { source: 'groceries/token.ts', copy: 'token.ts' },
    { source: 'groceries/handler.ts', copy: 'handler.ts' },
  ],
};

/** The mcp (connector) function's copies. */
const MCP: VendorTarget = {
  dir: 'supabase/functions/mcp/core',
  files: [
    { source: 'paprika/tags.ts', copy: 'tags.ts' },
    { source: 'preferences/note-expiry.ts', copy: 'note-expiry.ts' },
    { source: 'plan/week.ts', copy: 'week.ts' },
    { source: 'recipes/courses.ts', copy: 'courses.ts' },
    { source: 'recipes/search.ts', copy: 'search.ts' },
    { source: 'recipes/limits.ts', copy: 'recipe-limits.ts' },
    { source: 'recipes/source-url.ts', copy: 'source-url.ts' },
    { source: 'add-recipes/draft.ts', copy: 'draft.ts' },
    { source: 'recipe-import/split-steps.ts', copy: 'split-steps.ts' },
    { source: 'recipe-import/instagram-export.ts', copy: 'instagram-export.ts' },
    { source: 'connector/recipe-input.ts', copy: 'recipe-input.ts' },
    { source: 'connector/untrusted.ts', copy: 'untrusted.ts' },
    { source: 'connector/jwt.ts', copy: 'jwt.ts' },
    { source: 'connector/keys.ts', copy: 'keys.ts' },
    { source: 'connector/db.ts', copy: 'db.ts' },
    { source: 'connector/shape.ts', copy: 'shape.ts' },
    { source: 'connector/tools.ts', copy: 'tools.ts' },
    { source: 'connector/handler.ts', copy: 'handler.ts' },
    { source: 'connector/config.ts', copy: 'config.ts' },
    { source: 'connector/fix.ts', copy: 'fix.ts' },
    { source: 'connector/fix-queue.ts', copy: 'fix-queue.ts' },
    { source: 'ingredients/likely-matches.ts', copy: 'likely-matches.ts' },
    { source: 'ingredients/line-text.ts', copy: 'line-text.ts' },
    { source: 'ingredients/units-display.ts', copy: 'units-display.ts' },
    { source: 'ingredients/reading.ts', copy: 'reading.ts' },
    { source: 'ingredients/version.ts', copy: 'version.ts' },
    { source: 'ingredients/alternatives.ts', copy: 'alternatives.ts' },
    { source: 'ingredients/amount-last.ts', copy: 'amount-last.ts' },
    { source: 'ingredients/commas.ts', copy: 'commas.ts' },
    { source: 'ingredients/component.ts', copy: 'component.ts' },
    { source: 'ingredients/equipment.ts', copy: 'equipment.ts' },
    { source: 'ingredients/flag.ts', copy: 'flag.ts' },
    { source: 'ingredients/label.ts', copy: 'label.ts' },
    { source: 'ingredients/match.ts', copy: 'match.ts' },
    { source: 'ingredients/measure.ts', copy: 'measure.ts' },
    { source: 'ingredients/normalize.ts', copy: 'normalize.ts' },
    { source: 'ingredients/notes.ts', copy: 'notes.ts' },
    { source: 'ingredients/numbers.ts', copy: 'numbers.ts' },
    { source: 'ingredients/parse.ts', copy: 'parse.ts' },
    { source: 'ingredients/pepper.ts', copy: 'pepper.ts' },
    { source: 'ingredients/rows.ts', copy: 'rows.ts' },
    { source: 'ingredients/singular.ts', copy: 'singular.ts' },
    { source: 'ingredients/units.ts', copy: 'units.ts' },
    { source: 'ingredients/words.ts', copy: 'words.ts' },
    { source: 'ingredients/types.ts', copy: 'ingredient-types.ts' },
  ],
};

/**
 * The recipes (Add recipes) function's copies: the request handler, the
 * guarded page fetch, the recipe readers, and the ingredient parser. Two
 * sources share the name types.ts, so their copies are renamed.
 */
const ADD_RECIPES: VendorTarget = {
  dir: 'supabase/functions/recipes/core',
  files: [
    { source: 'add-recipes/draft.ts', copy: 'draft.ts' },
    { source: 'add-recipes/handler.ts', copy: 'handler.ts' },
    { source: 'add-recipes/summary.ts', copy: 'summary.ts' },
    { source: 'groceries/token.ts', copy: 'token.ts' },
    { source: 'ingredients/alternatives.ts', copy: 'alternatives.ts' },
    { source: 'ingredients/amount-last.ts', copy: 'amount-last.ts' },
    { source: 'ingredients/commas.ts', copy: 'commas.ts' },
    { source: 'ingredients/component.ts', copy: 'component.ts' },
    { source: 'ingredients/equipment.ts', copy: 'equipment.ts' },
    { source: 'ingredients/flag.ts', copy: 'flag.ts' },
    { source: 'ingredients/label.ts', copy: 'label.ts' },
    { source: 'ingredients/match.ts', copy: 'match.ts' },
    { source: 'ingredients/measure.ts', copy: 'measure.ts' },
    { source: 'ingredients/normalize.ts', copy: 'normalize.ts' },
    { source: 'ingredients/notes.ts', copy: 'notes.ts' },
    { source: 'ingredients/numbers.ts', copy: 'numbers.ts' },
    { source: 'ingredients/parse.ts', copy: 'parse.ts' },
    { source: 'ingredients/pepper.ts', copy: 'pepper.ts' },
    { source: 'ingredients/rows.ts', copy: 'rows.ts' },
    { source: 'ingredients/singular.ts', copy: 'singular.ts' },
    { source: 'ingredients/types.ts', copy: 'ingredient-types.ts' },
    { source: 'ingredients/units.ts', copy: 'units.ts' },
    { source: 'ingredients/words.ts', copy: 'words.ts' },
    { source: 'recipe-import/caption-detail.ts', copy: 'caption-detail.ts' },
    { source: 'recipe-import/detect-partial.ts', copy: 'detect-partial.ts' },
    { source: 'recipe-import/duration.ts', copy: 'duration.ts' },
    { source: 'recipe-import/extract.ts', copy: 'extract.ts' },
    { source: 'recipe-import/fetch-page.ts', copy: 'fetch-page.ts' },
    { source: 'recipe-import/find-recipe.ts', copy: 'find-recipe.ts' },
    { source: 'recipe-import/html-text.ts', copy: 'html-text.ts' },
    { source: 'recipe-import/instagram-caption.ts', copy: 'instagram-caption.ts' },
    { source: 'recipe-import/instagram-export.ts', copy: 'instagram-export.ts' },
    { source: 'recipe-import/json-ld.ts', copy: 'json-ld.ts' },
    { source: 'recipe-import/json.ts', copy: 'json.ts' },
    { source: 'recipe-import/limits.ts', copy: 'limits.ts' },
    { source: 'recipe-import/lines.ts', copy: 'lines.ts' },
    { source: 'recipe-import/reader-view.ts', copy: 'reader-view.ts' },
    { source: 'recipe-import/servings.ts', copy: 'servings.ts' },
    { source: 'recipe-import/split-steps.ts', copy: 'split-steps.ts' },
    { source: 'recipe-import/types.ts', copy: 'import-types.ts' },
    { source: 'recipe-import/url-guard.ts', copy: 'url-guard.ts' },
  ],
};

export const VENDOR_TARGETS: readonly VendorTarget[] = [GROCERY_SYNC, MCP, ADD_RECIPES];

/** The grocery-sync copies, kept under their old names. */
export const VENDOR_DIR = GROCERY_SYNC.dir;
export const VENDORED_FILES = GROCERY_SYNC.files;

const IMPORT_FROM = /(from\s+')(\.{1,2}\/[^']+)(')/g;

/** The copy's name for a relative import in `source`, or an error. */
function copyNameFor(files: readonly VendoredFile[], source: string, specifier: string): string {
  const dir = source.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '..') dir.pop();
    else if (part !== '.') dir.push(part);
  }
  const target = `${dir.join('/')}.ts`;
  const found = files.find((file) => file.source === target);
  if (found === undefined) {
    throw new Error(`${source} imports ${specifier}, which is not copied to the same function`);
  }
  return found.copy;
}

/**
 * The text of the copy of `source`, given the source's text. `files` is
 * the target's list, which every relative import must be in. It defaults
 * to the grocery-sync list.
 */
export function vendorCopy(
  source: string,
  text: string,
  files: readonly VendoredFile[] = VENDORED_FILES,
): string {
  const body = text.replace(
    IMPORT_FROM,
    (_match, start: string, specifier: string, end: string) =>
      `${start}./${copyNameFor(files, source, specifier)}${end}`,
  );
  const header =
    `// GENERATED from packages/core/src/${source}. Do not edit.\n` +
    '// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.\n\n';
  return header + body;
}
