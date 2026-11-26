import { describe, expect, it } from 'vitest';
import { buildGroceryDraft, type RecipeLineInput } from './combine';
import { markMadeInRecipe } from './made-in-recipe';

const line = (position: number, originalText: string, item: string): RecipeLineInput => ({
  recipeId: 'r1',
  recipeTitle: 'Chicken',
  position,
  canonicalIngredientId: null,
  ingredientName: null,
  item,
  originalText,
  quantity: null,
  quantityMax: null,
  unit: null,
  buyAs: 'whole',
  reviewReason: null,
});

const lines = [line(0, 'all of the sauce', 'sauce'), line(1, '1 jar pasta sauce', 'pasta sauce')];
const recipes = new Map([['r1', { sectionNames: ['sauce', 'sauce'], steps: [] }]]);

describe('markMadeInRecipe', () => {
  it('marks the reference and leaves the shop-bought line', () => {
    const marked = markMadeInRecipe(lines, recipes, []);
    expect(marked.map((l) => l.madeInRecipe)).toEqual(['sauce', undefined]);
  });

  it('sends no sauce line, but still sends pasta sauce', () => {
    const draft = buildGroceryDraft(markMadeInRecipe(lines, recipes, []));
    expect(draft.map((g) => g.name.toLowerCase())).toEqual(['pasta sauce']);
  });

  it('sends the line when the person chose to buy it', () => {
    const marked = markMadeInRecipe(lines, recipes, []).map((l) => ({ ...l, buyInstead: true }));
    expect(buildGroceryDraft(marked)).toHaveLength(2);
  });

  it('never counts a recipe as part of itself', () => {
    const own = new Map([['r1', { sectionNames: [], steps: ['Serve with the chicken sauce.'] }]]);
    const marked = markMadeInRecipe([line(0, 'the chicken sauce', 'chicken sauce')], own, [
      { id: 'r1', title: 'Chicken sauce' },
    ]);
    expect(marked[0]?.madeInRecipe).toBeUndefined();
  });

  it('uses a component recipe that the method names', () => {
    const rs = new Map([['r1', { sectionNames: [], steps: ['Top with the dressing.'] }]]);
    const marked = markMadeInRecipe([line(0, '1 portion dressing', 'dressing')], rs, [
      { id: 'r2', title: 'Dressing' },
    ]);
    expect(marked[0]?.madeInRecipe).toBe('Dressing');
  });
});
