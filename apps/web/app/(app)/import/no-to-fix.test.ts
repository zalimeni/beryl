import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// To fix lives under Recipes only (#357). The Import page draws no list, and
// no link in the app goes to the old address.
const read = (file: string): string => readFileSync(join(__dirname, file), 'utf8');

describe('the Import page and To fix', () => {
  it.each(['page.tsx', 'loading.tsx'])('%s draws no To fix section', (file) => {
    expect(read(file)).not.toMatch(/ToFixSection|to-fix-heading|TO_FIX_ID/);
  });

  it.each(['instagram-import.tsx', 'paprika-import.tsx', '../recipes/[id]/page.tsx'])(
    '%s links to To fix through toFixHref',
    (file) => {
      const source = read(file);
      expect(source).not.toContain('import#');
      expect(source).toContain('toFixHref()');
    },
  );
});
