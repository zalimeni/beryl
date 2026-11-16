import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { generateTypes, outputFile } from './generate';

describe('database.types.ts', () => {
  it('matches fresh output from the migrations (run `pnpm db:types`)', async () => {
    const committed = await readFile(outputFile, 'utf8');
    const fresh = await generateTypes();
    expect(committed === fresh, 'database.types.ts is stale. Run `pnpm db:types`.').toBe(true);
  }, 120_000);
});
