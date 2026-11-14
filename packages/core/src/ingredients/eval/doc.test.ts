import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderReport } from './report';

describe('docs/ingredient-parsing.md', () => {
  const url = new URL('../../../../../docs/ingredient-parsing.md', import.meta.url);
  const doc = readFileSync(fileURLToPath(url), 'utf8');
  const { tables } = renderReport();

  // The first three tables are the results. The by-shape table is for debugging only.
  it.each([0, 1, 2])('holds results table %i exactly as the eval script prints it', (index) => {
    expect(doc).toContain(tables[index]);
  });
});
