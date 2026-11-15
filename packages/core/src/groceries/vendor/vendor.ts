// The grocery-sync Edge Function runs in Deno and is deployed from
// supabase/functions only, so it cannot import @beryl/core as a package. It
// imports a copy of the few files it needs instead. This file says which
// files, and how each copy differs from its source: a header, and import
// paths that Deno can resolve (explicit `.ts`, all files in one folder).
// Pure. `cli.ts` writes the copies, and `vendor.test.ts` fails when a copy
// is out of date.

/** Where the copies live, relative to the repository root. */
export const VENDOR_DIR = 'supabase/functions/grocery-sync/core';

/** Source files, relative to packages/core/src, and the name of each copy. */
export const VENDORED_FILES: readonly { source: string; copy: string }[] = [
  { source: 'recipe-import/html-text.ts', copy: 'html-text.ts' },
  { source: 'groceries/snapshot.ts', copy: 'snapshot.ts' },
  { source: 'groceries/summary.ts', copy: 'summary.ts' },
  { source: 'groceries/token.ts', copy: 'token.ts' },
  { source: 'groceries/handler.ts', copy: 'handler.ts' },
];

const IMPORT_FROM = /(from\s+')(\.{1,2}\/[^']+)(')/g;

/** The copy's name for a relative import in `source`, or an error. */
function copyNameFor(source: string, specifier: string): string {
  const dir = source.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '..') dir.pop();
    else if (part !== '.') dir.push(part);
  }
  const target = `${dir.join('/')}.ts`;
  const found = VENDORED_FILES.find((file) => file.source === target);
  if (found === undefined) {
    throw new Error(`${source} imports ${specifier}, which is not in VENDORED_FILES`);
  }
  return found.copy;
}

/** The text of the copy of `source`, given the source's text. */
export function vendorCopy(source: string, text: string): string {
  const body = text.replace(
    IMPORT_FROM,
    (_match, start: string, specifier: string, end: string) =>
      `${start}./${copyNameFor(source, specifier)}${end}`,
  );
  const header =
    `// GENERATED from packages/core/src/${source}. Do not edit.\n` +
    '// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.\n\n';
  return header + body;
}
