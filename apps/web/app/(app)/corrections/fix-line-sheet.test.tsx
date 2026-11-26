import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SheetValues } from '../../../lib/corrections/line-sheet';
import { FixLineSheet } from './fix-line-sheet';

// The actions run on the server. The first render never calls them.
vi.mock('./sheet-actions', () => ({
  searchIngredientsAction: vi.fn(),
  sheetHintsAction: vi.fn(),
}));

const initial: SheetValues = {
  amount: '2',
  unit: 'can',
  ingredient: 'chickpeas',
  note: 'drained',
  buyAs: '',
};

function render(over: { open?: boolean; originalText?: string; showBuyAs?: boolean } = {}): string {
  return renderToStaticMarkup(
    <FixLineSheet
      open={over.open ?? true}
      onClose={() => {}}
      originalText={over.originalText ?? '2 tins chickpeas drained'}
      lineId={null}
      initial={initial}
      showBuyAs={over.showBuyAs ?? false}
      save={async () => ({ status: 'success', message: 'ok' })}
      split={async () => ({ status: 'success', message: 'ok' })}
      onSaved={() => {}}
    />,
  );
}

describe('FixLineSheet', () => {
  it('shows the original text first, read only, and the preview from the fields', () => {
    const markup = render();
    expect(markup.indexOf('From the recipe')).toBeLessThan(markup.indexOf('Amount'));
    expect(markup).toContain('2 tins chickpeas drained');
    expect(markup).toContain('Will read as');
    expect(markup).toContain('<strong>2 tins chickpeas, drained</strong>');
  });

  it('has the plain labels and the three actions', () => {
    const markup = render();
    for (const text of [
      'Amount',
      'Unit',
      'No unit',
      'Ingredient',
      'Note',
      'Split into two lines',
    ]) {
      expect(markup).toContain(text);
    }
    expect(markup).toMatch(/>Save</);
    expect(markup).toMatch(/>Cancel</);
  });

  it('offers the unit as a list with the display word beside the key', () => {
    expect(render()).toContain('can (tin)');
  });

  it.each([
    [true, true],
    [false, false],
  ])('shows "How you buy it" only when asked (%s)', (showBuyAs, shown) => {
    expect(render({ showBuyAs }).includes('How you buy it')).toBe(shown);
  });

  it('draws the original as text, never as markup', () => {
    const markup = render({ originalText: '<img src=x onerror=alert(1)> salt' });
    expect(markup).not.toContain('<img');
    expect(markup).toContain('&lt;img');
  });

  it('draws nothing inside while closed, so each opening starts fresh', () => {
    expect(render({ open: false })).not.toContain('From the recipe');
  });
});
