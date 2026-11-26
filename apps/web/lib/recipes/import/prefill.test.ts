import type { ExtractedRecipe } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { IMPORT_STATUS, prefillValues, sourceUrlVariants } from './prefill';
import { parseRecipeForm } from '../validate';

const recipe: ExtractedRecipe = {
  title: 'Simple Tomato Soup',
  sourceName: 'Example Kitchen Notes',
  sourceUrl: 'https://recipes.example/tomato-soup/',
  author: 'Sample Cook',
  servings: 4,
  activeMinutes: 35,
  ingredients: ['2 tbsp olive oil', '1 onion, diced', 'For the topping:', '1 tbsp parsley'],
  steps: ['Warm the oil.', 'Cook the onion.'],
  warnings: [],
};

describe('prefillValues', () => {
  it('maps every editor field', () => {
    expect(prefillValues(recipe)).toEqual({
      title: 'Simple Tomato Soup',
      sourceName: 'Example Kitchen Notes',
      sourceUrl: 'https://recipes.example/tomato-soup/',
      servings: '4',
      activeMinutes: '35',
      unattendedMinutes: '',
      role: 'either',
      status: 'to_try',
      rating: '',
      notes: '',
      ingredients: '2 tbsp olive oil\n1 onion, diced\nFor the topping:\n1 tbsp parsley',
      steps: 'Warm the oil.\nCook the onion.',
      tags: '',
      courses: '',
      buyAs: '',
      excludeFromFixtures: '',
    });
  });

  it('starts as "to try"', () => {
    expect(IMPORT_STATUS).toBe('to_try');
    expect(prefillValues(recipe).status).toBe('to_try');
  });

  it('leaves unattended minutes empty, always', () => {
    expect(prefillValues({ ...recipe, activeMinutes: 600 }).unattendedMinutes).toBe('');
  });

  it('uses empty text for what the page lacked', () => {
    const values = prefillValues({
      ...recipe,
      sourceName: null,
      sourceUrl: null,
      servings: null,
      activeMinutes: null,
      steps: [],
    });
    expect(values).toMatchObject({
      sourceName: '',
      sourceUrl: '',
      servings: '',
      activeMinutes: '',
      steps: '',
    });
  });

  it('gives values the editor accepts', () => {
    const parsed = parseRecipeForm(prefillValues(recipe));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data).toMatchObject({
        title: 'Simple Tomato Soup',
        servings: 4,
        activeMinutes: 35,
        unattendedMinutes: null,
        status: 'to_try',
        role: 'either',
      });
    }
  });

  it('keeps steps as separate lines, and a step with a line break on one line', () => {
    expect(prefillValues({ ...recipe, steps: ['One.\nTwo.', 'Three.'] }).steps).toBe(
      'One. Two.\nThree.',
    );
  });

  it('keeps text as plain text and does not change it', () => {
    const odd = '<b>1 cup</b> & "quotes"';
    expect(prefillValues({ ...recipe, ingredients: [odd] }).ingredients).toBe(odd);
  });
});

describe('sourceUrlVariants', () => {
  it('adds the form without a fragment and the form with the slash toggled', () => {
    expect(sourceUrlVariants(['https://recipes.example/soup#top'])).toEqual([
      'https://recipes.example/soup#top',
      'https://recipes.example/soup',
      'https://recipes.example/soup/',
    ]);
    expect(sourceUrlVariants(['https://recipes.example/soup/'])).toEqual([
      'https://recipes.example/soup/',
      'https://recipes.example/soup',
    ]);
  });

  it('handles the site root', () => {
    expect(sourceUrlVariants(['https://recipes.example/'])).toEqual(['https://recipes.example/']);
  });

  it('keeps the query', () => {
    expect(sourceUrlVariants(['https://recipes.example/soup?id=3'])).toContain(
      'https://recipes.example/soup?id=3',
    );
  });

  it('has no repeats across addresses and skips nulls, junk, and other schemes', () => {
    const variants = sourceUrlVariants([
      'https://recipes.example/soup',
      'https://recipes.example/soup/',
      null,
      undefined,
      'not a url',
      'javascript:alert(1)',
      'ftp://recipes.example/soup',
    ]);
    expect(variants).toEqual(['https://recipes.example/soup', 'https://recipes.example/soup/']);
  });

  it('drops addresses over the length limit and caps the list', () => {
    expect(sourceUrlVariants([`https://recipes.example/${'a'.repeat(2100)}`])).toEqual([]);
    const many = Array.from({ length: 20 }, (_, index) => `https://recipes.example/${index}`);
    expect(sourceUrlVariants(many).length).toBeLessThanOrEqual(8);
  });
});
