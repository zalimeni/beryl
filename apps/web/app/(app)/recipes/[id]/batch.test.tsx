import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The basket button calls server actions, which need the server.
vi.mock('../../groceries/basket-actions', () => ({ addToBasket: vi.fn(), sendBasketNow: vi.fn() }));
import { AddToGroceriesLink, BatchProvider, ScaledLine } from './batch';

const line = { originalText: '200 g pasta', quantity: 200, quantityMax: null, unit: 'g' };

describe('BatchProvider', () => {
  it('offers the five chips and starts at 1', () => {
    const markup = renderToStaticMarkup(
      <BatchProvider servings={4}>
        <ScaledLine line={line} flagged={false} />
      </BatchProvider>,
    );
    expect(markup.match(/<button/g)).toHaveLength(5);
    expect(markup).toContain('×½');
    expect(markup).toMatch(
      /aria-label="Batch 1"[^>]*>|aria-pressed="true"[^>]*aria-label="Batch 1"/,
    );
    expect(markup).toContain('Serves 4');
    expect(markup).toContain('200 g pasta');
  });

  it('shows no servings text when servings are unknown', () => {
    const markup = renderToStaticMarkup(<BatchProvider servings={null}>{null}</BatchProvider>);
    expect(markup).not.toContain('Serves');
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
