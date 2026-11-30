import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('YesterdayRow', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('./actions', () => ({ markCookedAction: vi.fn() }));
  });

  it.each([
    ['the meal', 'Yesterday: <strong>Test stew</strong>'],
    ['Cooked', '>Cooked<'],
    ["Didn't", 'Didn&#x27;t<'],
    ['the entry id', 'value="entry-1"'],
  ])('shows %s', async (_name, text) => {
    const { YesterdayRow } = await import('./yesterday-row');
    const html = renderToStaticMarkup(
      createElement(YesterdayRow, { entryId: 'entry-1', title: 'Test stew' }),
    );
    expect(html).toContain(text);
  });
});
