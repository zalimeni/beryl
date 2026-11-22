import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recipes = [{ id: 'r-1', title: 'Test recipe' }];

describe('PickRecipeForm', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../actions', () => ({ pickRecipeAction: vi.fn(), logCookedAction: vi.fn() }));
  });

  async function render(props: { swapId?: string | null; mealId?: string | null }) {
    const { PickRecipeForm } = await import('./pick-recipe-form');
    return renderToStaticMarkup(
      <PickRecipeForm
        day="2026-11-20"
        swapId={props.swapId ?? null}
        mealId={props.mealId ?? null}
        logging={false}
        currentRecipeId={null}
        recipes={recipes}
        hasMore={false}
        searched={false}
        suggestions={[]}
      />,
    );
  }

  it('asks for the kind of meal when adding a meal', async () => {
    const markup = await render({});
    expect(markup).toContain('Kind of meal');
    expect(markup).not.toContain('name="meal"');
  });

  it.each([
    ['a side or dessert', { mealId: 'main-1' }, 'name="meal" value="main-1"'],
    ['a swap', { swapId: 'entry-1' }, 'name="swap" value="entry-1"'],
  ])('sends the meal and skips the kind for %s', async (_name, props, field) => {
    const markup = await render(props);
    expect(markup).toContain(field);
    expect(markup).not.toContain('Kind of meal');
    expect(markup).toContain('value="r-1"');
  });
});
