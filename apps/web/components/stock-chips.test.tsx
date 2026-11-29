import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../app/(app)/groceries/pantry/actions', () => ({ saveStockLevel: vi.fn() }));

const { StockChips, StockLevelControl } = await import('./stock-chips');

describe('StockChips', () => {
  it('shows the four levels, with the pressed one marked', () => {
    const markup = renderToStaticMarkup(<StockChips name="cumin" value="low" onPick={() => {}} />);
    expect(markup).toContain('aria-label="Stock of cumin"');
    for (const label of ['Plenty', 'Some', 'Running low', 'Out']) expect(markup).toContain(label);
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(markup).toMatch(/aria-pressed="true"[^>]*>Running low/);
  });

  it.each([
    [true, 'Out, buy now'],
    [false, '>Out<'],
  ])('buyNow %s words the last chip %s', (buyNow, text) => {
    const markup = renderToStaticMarkup(
      <StockChips name="cumin" value={null} onPick={() => {}} buyNow={buyNow} />,
    );
    expect(markup).toContain(text);
    expect(markup).not.toContain('aria-pressed="true"');
  });

  it('disables the chips while a save runs', () => {
    const markup = renderToStaticMarkup(
      <StockChips name="cumin" value="some" onPick={() => {}} disabled />,
    );
    expect(markup.match(/disabled=""/g)).toHaveLength(4);
  });
});

describe('StockLevelControl', () => {
  it('starts on the level it is given, with no error', () => {
    const markup = renderToStaticMarkup(
      <StockLevelControl ingredientId="x" name="cumin" initial="plenty" />,
    );
    expect(markup).toMatch(/aria-pressed="true"[^>]*>Plenty/);
    expect(markup).not.toContain('role="alert"');
  });
});
