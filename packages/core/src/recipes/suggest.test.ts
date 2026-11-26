import { describe, expect, it } from 'vitest';
import {
  buildVocabulary,
  completeWord,
  currentWord,
  rankSuggestions,
  withoutCurrentWord,
  wordsOf,
  type VocabularyEntry,
} from './suggest';

const source = (
  title: string,
  extra: { tags?: string[]; courses?: string[]; ingredients?: string[] } = {},
) => ({ title, tags: [], courses: [], ingredients: [], ...extra });

describe('wordsOf', () => {
  it.each([
    ['', []],
    ['Chicken and Leek Pie', ['chicken', 'leek', 'pie']],
    ["Mum's 3-bean chilli", ['mum', 'bean', 'chilli']],
    ['Crème brûlée', ['crème', 'brûlée']],
    ['of an', []],
  ])('%j gives %j', (text, expected) => {
    expect(wordsOf(text)).toEqual(expected);
  });
});

describe('buildVocabulary', () => {
  it('counts each term once per recipe and keeps the kinds apart', () => {
    const vocabulary = buildVocabulary([
      source('Chicken chicken pie', {
        tags: ['Comfort'],
        courses: ['dinner'],
        ingredients: ['chicken thighs'],
      }),
      source('Chicken soup', { tags: ['comfort', ' '], courses: ['dinner'] }),
    ]);
    expect(vocabulary).toEqual([
      { text: 'chicken', kind: 'word', count: 2 },
      { text: 'comfort', kind: 'tag', count: 2 },
      { text: 'dinner', kind: 'course', count: 2 },
      { text: 'pie', kind: 'word', count: 1 },
      { text: 'soup', kind: 'word', count: 1 },
      { text: 'thighs', kind: 'word', count: 1 },
    ]);
  });

  it('is empty for no recipes', () => {
    expect(buildVocabulary([])).toEqual([]);
  });
});

describe('currentWord, completeWord, withoutCurrentWord', () => {
  it.each([
    ['', '', 'chicken ', ''],
    ['chick', 'chick', 'chicken ', ''],
    ['Leek Chick', 'chick', 'Leek chicken ', 'Leek'],
    ['leek ', '', 'leek chicken ', 'leek'],
  ])('%j: word %j, complete %j, without %j', (q, word, completed, without) => {
    expect(currentWord(q)).toBe(word);
    expect(completeWord(q, 'chicken')).toBe(completed);
    expect(withoutCurrentWord(q)).toBe(without);
  });
});

describe('rankSuggestions', () => {
  const vocabulary: VocabularyEntry[] = [
    { text: 'chicken', kind: 'word', count: 9 },
    { text: 'chickpea', kind: 'word', count: 4 },
    { text: 'chicory', kind: 'word', count: 1 },
    { text: 'rotisserie chicken', kind: 'tag', count: 3 },
    { text: 'chicken-free', kind: 'tag', count: 2 },
    { text: 'chilled', kind: 'course', count: 8 },
    { text: 'leek', kind: 'word', count: 5 },
  ];
  const texts = (q: string, limit?: number) =>
    rankSuggestions(vocabulary, q, limit).map((entry) => `${entry.kind}:${entry.text}`);

  it.each<[string, string[]]>([
    ['', []],
    ['c', []],
    ['  ', []],
    ['leek ', []],
    // Words first by count, then tags that start with it, then a later word.
    ['chick', ['word:chicken', 'word:chickpea', 'tag:chicken-free', 'tag:rotisserie chicken']],
    ['CHICK', ['word:chicken', 'word:chickpea', 'tag:chicken-free', 'tag:rotisserie chicken']],
    ['leek chick', ['word:chicken', 'word:chickpea', 'tag:chicken-free', 'tag:rotisserie chicken']],
    ['chicken', ['tag:chicken-free', 'tag:rotisserie chicken']],
    ['chil', ['course:chilled']],
    ['zzz', []],
  ])('for %j offers %j', (q, expected) => {
    expect(texts(q)).toEqual(expected);
  });

  it('offers a word that is typed in full only as a longer word', () => {
    expect(texts('chicken')).not.toContain('word:chicken');
  });

  it('cuts the list to the limit', () => {
    expect(texts('chi', 2)).toEqual(['word:chicken', 'word:chickpea']);
  });
});
