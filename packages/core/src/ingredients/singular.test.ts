import { describe, expect, it } from 'vitest';
import { singularize, singularizePhrase } from './singular';

describe('singularize', () => {
  it.each([
    ['tomatoes', 'tomato'],
    ['potatoes', 'potato'],
    ['berries', 'berry'],
    ['cherries', 'cherry'],
    ['peaches', 'peach'],
    ['radishes', 'radish'],
    ['boxes', 'box'],
    ['carrots', 'carrot'],
    ['eggs', 'egg'],
    ['peas', 'pea'],
    ['pies', 'pie'],
    ['cheeses', 'cheese'],
    ['leaves', 'leaf'],
    ['loaves', 'loaf'],
    ['Onions', 'onion'],
  ])('%s -> %s', (word, singular) => {
    expect(singularize(word)).toBe(singular);
  });

  it.each([
    'asparagus',
    'hummus',
    'couscous',
    'molasses',
    'chives',
    'brussels',
    'oats',
    'cookies',
    'swiss',
    'watercress',
    'rice',
    'egg',
    'gas',
    'tomato',
  ])('leaves %s alone', (word) => {
    expect(singularize(word)).toBe(word);
  });
});

describe('singularizePhrase', () => {
  it.each([
    ['cherry tomatoes', 'cherry tomato'],
    ['chicken breasts', 'chicken breast'],
    ['salt and peppers', 'salt and pepper'],
    ['brussels sprouts', 'brussels sprout'],
    ['  green  onions ', 'green onion'],
    ['', ''],
  ])('%j -> %j', (phrase, singular) => {
    expect(singularizePhrase(phrase)).toBe(singular);
  });
});
