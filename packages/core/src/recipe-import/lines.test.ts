import { describe, expect, it } from 'vitest';
import { flattenInstructions, ingredientLines } from './lines';

describe('ingredientLines', () => {
  it('reads recipeIngredient', () => {
    expect(ingredientLines({ recipeIngredient: ['2 eggs', ' 1 cup milk '] }).items).toEqual([
      '2 eggs',
      '1 cup milk',
    ]);
  });

  it('falls back to the old ingredients property', () => {
    expect(ingredientLines({ ingredients: ['2 eggs'] }).items).toEqual(['2 eggs']);
    expect(ingredientLines({ recipeIngredient: [], ingredients: ['2 eggs'] }).items).toEqual([
      '2 eggs',
    ]);
  });

  it('splits a single string on line breaks', () => {
    expect(ingredientLines({ recipeIngredient: '2 eggs\n1 cup milk\n\n' }).items).toEqual([
      '2 eggs',
      '1 cup milk',
    ]);
  });

  it('accepts objects with text or name, and drops numbers and empty entries', () => {
    expect(
      ingredientLines({
        recipeIngredient: [{ text: '1 egg' }, { name: 'salt' }, 3, '', '  ', null, {}],
      }).items,
    ).toEqual(['1 egg', 'salt']);
  });

  it('returns an empty list when there is nothing', () => {
    expect(ingredientLines({}).items).toEqual([]);
    expect(ingredientLines({ recipeIngredient: 5 }).items).toEqual([]);
  });
});

describe('flattenInstructions', () => {
  it('splits one string into steps', () => {
    expect(flattenInstructions('Chop.\nCook.<br>Serve.').items).toEqual([
      'Chop.',
      'Cook.',
      'Serve.',
    ]);
  });

  it('reads a list of strings, one step each', () => {
    expect(flattenInstructions(['Chop.', ' Cook. ', '']).items).toEqual(['Chop.', 'Cook.']);
  });

  it('keeps a line break inside a list item as one step', () => {
    expect(flattenInstructions(['Chop.\nThen slice.']).items).toEqual(['Chop. Then slice.']);
  });

  it('reads HowToStep text and falls back to name', () => {
    expect(
      flattenInstructions([
        { '@type': 'HowToStep', text: 'Mix.' },
        { '@type': 'HowToStep', name: 'Bake.' },
        { '@type': 'HowToStep', name: 'Ignored name', text: 'Serve.' },
        { '@type': 'HowToStep' },
      ]).items,
    ).toEqual(['Mix.', 'Bake.', 'Serve.']);
  });

  it('flattens sections and drops their names', () => {
    expect(
      flattenInstructions([
        {
          '@type': 'HowToSection',
          name: 'Dough',
          itemListElement: [
            { '@type': 'HowToStep', text: 'Mix.' },
            { '@type': 'HowToStep', text: 'Rest.' },
          ],
        },
        {
          '@type': 'HowToSection',
          name: 'Bake',
          itemListElement: { '@type': 'HowToStep', text: 'Bake.' },
        },
        { '@type': 'HowToSection', name: 'Empty section', itemListElement: [] },
      ]).items,
    ).toEqual(['Mix.', 'Rest.', 'Bake.']);
  });

  it('flattens a step that only holds directions', () => {
    expect(
      flattenInstructions([
        {
          '@type': 'HowToStep',
          name: 'Prepare',
          itemListElement: [
            { '@type': 'HowToDirection', text: 'Wash.' },
            { '@type': 'HowToDirection', text: 'Chop.' },
          ],
        },
      ]).items,
    ).toEqual(['Wash.', 'Chop.']);
  });

  it('strips tags and entities in steps', () => {
    expect(flattenInstructions([{ text: '<p>Stir &amp; serve.</p>' }]).items).toEqual([
      'Stir & serve.',
    ]);
  });

  it('returns nothing for missing or odd input', () => {
    expect(flattenInstructions(undefined).items).toEqual([]);
    expect(flattenInstructions(null).items).toEqual([]);
    expect(flattenInstructions(42).items).toEqual([]);
    expect(flattenInstructions({}).items).toEqual([]);
  });

  it('stops at a sane depth', () => {
    let nested: unknown = { text: 'deep' };
    for (let level = 0; level < 20; level += 1) nested = { itemListElement: [nested] };
    expect(flattenInstructions(nested).items).toEqual([]);
  });
});
