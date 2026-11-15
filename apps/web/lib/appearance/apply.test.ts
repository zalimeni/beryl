import { describe, expect, it } from 'vitest';
import { applyAppearance, type DatasetHolder } from './apply';
import type { Appearance } from './settings';

const root = (): DatasetHolder => ({ dataset: {} });

describe('applyAppearance', () => {
  it('sets both attributes', () => {
    const element = root();
    applyAppearance(element, { theme: 'dark', density: 'compact' });
    expect(element.dataset).toEqual({ theme: 'dark', density: 'compact' });
  });

  it('replaces what was there, so a preview can go back', () => {
    const element = root();
    applyAppearance(element, { theme: 'dark', density: 'compact' });
    applyAppearance(element, { theme: 'system', density: 'roomy' });
    expect(element.dataset).toEqual({ theme: 'system', density: 'roomy' });
  });

  it('turns an unknown value into the default, as the server does', () => {
    const element = root();
    applyAppearance(element, { theme: 'neon', density: 'tiny' } as unknown as Appearance);
    expect(element.dataset).toEqual({ theme: 'system', density: 'roomy' });
  });
});
