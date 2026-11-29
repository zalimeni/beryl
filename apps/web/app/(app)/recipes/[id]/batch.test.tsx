import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The basket button calls server actions, which need the server.
vi.mock('../../groceries/basket-actions', () => ({ addToBasket: vi.fn(), sendBasketNow: vi.fn() }));
import { AddToGroceriesLink, BatchChips, BatchProvider, ScaledLine, ServesNote } from './batch';

const line = { originalText: '200 g pasta', quantity: 200, quantityMax: null, unit: 'g' };

function page(servings: number | null) {
  return renderToStaticMarkup(
    <BatchProvider servings={servings}>
      <BatchChips />
      <h2>
        Ingredients <ServesNote />
      </h2>
      <ScaledLine line={line} flagged={false} />
    </BatchProvider>,
  );
}

describe('BatchChips', () => {
  it('offers the five chips in one row and starts at 1', () => {
    const markup = page(4);
    expect(markup.match(/<button/g)).toHaveLength(5);
    expect(markup.match(/class="choice-row"/g)).toHaveLength(1);
    expect(markup).toContain('×½');
    expect(markup).toMatch(
      /aria-label="Batch 1"[^>]*>|aria-pressed="true"[^>]*aria-label="Batch 1"/,
    );
    expect(markup).toContain('200 g pasta');
  });

  it('names the group for a screen reader without showing a legend', () => {
    expect(page(4)).toContain('<legend class="visually-hidden">Batch size</legend>');
  });
});

describe('ServesNote', () => {
  it.each([
    [4, true],
    [null, false],
  ])('with servings %s the Ingredients heading shows serves: %s', (servings, shown) => {
    const markup = page(servings);
    expect(markup.includes('Serves 4')).toBe(shown);
    if (shown) expect(markup).toMatch(/<h2>Ingredients <span[^>]*>Serves 4<\/span><\/h2>/);
  });
});

describe('Add to groceries', () => {
  it('is a button, not a link to the review', () => {
    const markup = renderToStaticMarkup(
      <BatchProvider servings={4}>
        <AddToGroceriesLink recipeId="r1" />
      </BatchProvider>,
    );
    expect(markup).toMatch(/<button[^>]*>Add to groceries<\/button>/);
    expect(markup).not.toContain('/groceries/review');
  });
});
