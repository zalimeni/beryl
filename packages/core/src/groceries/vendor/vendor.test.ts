import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VENDOR_TARGETS, vendorCopy } from './vendor';

const srcDir = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

const COPIES = VENDOR_TARGETS.flatMap((target) =>
  target.files.map((file) => ({ ...file, dir: target.dir, files: target.files })),
);

describe('Edge Function copies of core files', () => {
  it.each(COPIES)('$dir/$copy matches $source', async ({ source, copy, dir, files }) => {
    const expected = vendorCopy(source, await readFile(join(srcDir, source), 'utf8'), files);
    const actual = await readFile(join(repoRoot, dir, copy), 'utf8');
    // When this fails, run `pnpm --filter @beryl/core vendor:functions`.
    expect(actual).toBe(expected);
  });
});

describe('vendorCopy', () => {
  it.each([
    [
      'groceries/handler.ts',
      "import { a } from './snapshot';",
      "import { a } from './snapshot.ts';",
    ],
    [
      'groceries/snapshot.ts',
      "import { cleanTextLine } from '../recipe-import/html-text';",
      "import { cleanTextLine } from './html-text.ts';",
    ],
    ['groceries/summary.ts', "const s = 'from ./x';", "const s = 'from ./x';"],
  ])('rewrites imports in %s', (source, line, expected) => {
    expect(vendorCopy(source, line).split('\n').at(-1)).toBe(expected);
  });

  it('refuses an import of a file that is not copied', () => {
    expect(() => vendorCopy('groceries/handler.ts', "import { x } from '../text';")).toThrow(
      /not copied to the same function/,
    );
  });

  it('gives each copy in a function its own name', () => {
    for (const target of VENDOR_TARGETS) {
      const names = target.files.map((file) => file.copy);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('marks the copy as generated', () => {
    expect(vendorCopy('groceries/token.ts', '')).toMatch(/^\/\/ GENERATED from packages\/core/);
  });
});
