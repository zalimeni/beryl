import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// The actions run on the server. The first render never calls them.
vi.mock('../../groceries/basket-actions', () => ({ addToBasket: vi.fn(), sendBasketNow: vi.fn() }));
vi.mock('../actions', () => ({ cookedTodayAction: vi.fn() }));
import { RecipeActionBar } from './action-bar';
import { BatchProvider } from './batch';

function bar(hasIngredients: boolean): string {
  return renderToStaticMarkup(
    <BatchProvider servings={4}>
      <RecipeActionBar recipeId="r1" hasIngredients={hasIngredients} />
    </BatchProvider>,
  );
}

describe('RecipeActionBar', () => {
  it('is a labelled group with Add to groceries, then Cooked today', () => {
    const markup = bar(true);
    expect(markup).toContain('class="sticky-actions"');
    expect(markup).toContain('role="group" aria-label="Recipe actions"');
    const add = markup.indexOf('Add to groceries');
    const cooked = markup.indexOf('Cooked today');
    expect(add).toBeGreaterThan(-1);
    expect(cooked).toBeGreaterThan(add);
  });

  it('puts the Cooked today form in the bar grid', () => {
    expect(bar(true)).toContain('class="cooked-today cooked-today-bar"');
  });

  it.each([
    [true, 2],
    [false, 1],
  ])('with ingredients %s it holds %s buttons', (hasIngredients, buttons) => {
    expect(bar(hasIngredients).match(/<button/g)).toHaveLength(buttons);
  });
});
