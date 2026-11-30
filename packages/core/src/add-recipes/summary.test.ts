import { describe, expect, it } from 'vitest';
import {
  alreadySavedSummary,
  askedSummary,
  replacedSummary,
  failureItemSummary,
  savedSummary,
  summaryTitle,
  TO_FIX_SUMMARY,
} from './summary';

describe('summaryTitle', () => {
  it.each([
    ['Lentil soup', 'Lentil soup'],
    ['  Two\nlines\t', 'Two lines'],
    ['Hidden‮mark​', 'Hidden mark'],
    ['Mark\u061Cs', 'Mark s'],
    ['Join\u2060er\u2062s\u2064', 'Join er s'],
    ['\uFEFFSoup', 'Soup'],
    ['a'.repeat(100), `${'a'.repeat(79)}…`],
  ])('%j becomes %j', (title, expected) => {
    expect(summaryTitle(title)).toBe(expected);
  });
});

describe('summaries', () => {
  it.each([
    [savedSummary('Soup'), 'Beryl: saved "Soup" to try.'],
    [alreadySavedSummary('Soup'), 'Beryl: "Soup" is already saved.'],
    [replacedSummary('Soup'), 'Beryl: updated "Soup" from the page.'],
    [
      askedSummary('Soup'),
      'Beryl: "Soup" is already saved, and you have changed it. Replace or keep it in To fix.',
    ],
    [TO_FIX_SUMMARY, 'Beryl: no recipe found. The link is in To fix.'],
    [failureItemSummary('no-recipe', true), 'A shared Instagram post had no recipe we could read.'],
    [failureItemSummary('blocked', false), 'A shared link had no recipe we could read.'],
    [failureItemSummary('paywalled', false), 'A shared link has its recipe behind a paywall.'],
    [
      failureItemSummary('recipe-not-parsed', true),
      'A shared post mentions a recipe, but we could not read one.',
    ],
    [failureItemSummary('recipe-by-message', true), 'The post offers the recipe by message only.'],
  ])('%j', (actual, expected) => {
    expect(actual).toBe(expected);
  });
});
