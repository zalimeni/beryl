import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));

import { RecipeSearchBox } from './recipe-search-box';

describe('RecipeSearchBox', () => {
  const markup = renderToStaticMarkup(<RecipeSearchBox q="leek" formRef={{ current: null }} />);

  it('is a combobox with a list, closed until there are suggestions', () => {
    expect(markup).toContain('role="combobox"');
    expect(markup).toContain('aria-autocomplete="list"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toMatch(/aria-controls="([^"]+)"/);
    expect(markup).toMatch(/<ul [^>]*role="listbox"[^>]*hidden/);
  });

  it('keeps the field name and id, and shows the address text', () => {
    expect(markup).toContain('id="q"');
    expect(markup).toContain('name="q"');
    expect(markup).toContain('value="leek"');
  });

  it('has a polite status for the number of suggestions', () => {
    expect(markup).toContain('role="status"');
  });
});
