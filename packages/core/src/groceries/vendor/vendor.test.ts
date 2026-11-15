import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VENDOR_DIR, VENDORED_FILES, vendorCopy } from './vendor';

const srcDir = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

describe('Edge Function copies of core files', () => {
  it.each(VENDORED_FILES)('$copy matches $source', async ({ source, copy }) => {
    const expected = vendorCopy(source, await readFile(join(srcDir, source), 'utf8'));
    const actual = await readFile(join(repoRoot, VENDOR_DIR, copy), 'utf8');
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
      /not in VENDORED_FILES/,
    );
  });

  it('marks the copy as generated', () => {
    expect(vendorCopy('groceries/token.ts', '')).toMatch(/^\/\/ GENERATED from packages\/core/);
  });
});
