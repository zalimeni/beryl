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
    { source: 'recipes/search.ts', copy: 'search.ts' },
    { source: 'connector/untrusted.ts', copy: 'untrusted.ts' },
    { source: 'connector/jwt.ts', copy: 'jwt.ts' },
    { source: 'connector/keys.ts', copy: 'keys.ts' },
    { source: 'connector/db.ts', copy: 'db.ts' },
    { source: 'connector/shape.ts', copy: 'shape.ts' },
    { source: 'connector/tools.ts', copy: 'tools.ts' },
    { source: 'connector/handler.ts', copy: 'handler.ts' },
    { source: 'connector/config.ts', copy: 'config.ts' },
  ],
};

export const VENDOR_TARGETS: readonly VendorTarget[] = [GROCERY_SYNC, MCP];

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
