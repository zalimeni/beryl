import { describe, expect, it } from 'vitest';
import { cleanTags, joinTags, normalizeTag, splitTagText, TAG_LIMITS } from './tags';

describe('normalizeTag', () => {
  it.each<[string, string, string | null]>([
    ['a plain word', 'soup', 'soup'],
    ['capitals', 'Weeknight', 'weeknight'],
    ['spaces at the ends', '  soup  ', 'soup'],
    ['runs of white space', 'main \t  dish', 'main dish'],
    ['accented letters', 'Crème Brûlée', 'crème brûlée'],
    ['40 characters', 'a'.repeat(40), 'a'.repeat(40)],
    ['40 characters with an emoji', `${'a'.repeat(39)}\u{1f372}`, `${'a'.repeat(39)}\u{1f372}`],
    ['41 characters', 'a'.repeat(41), null],
    ['nothing', '', null],
    ['only spaces', '   ', null],
    ['a comma', 'soup,stew', null],
    ['a control character', 'soup\u0007', null],
    ['a C1 control character', 'soup\u0085x', null],
  ])('with %s', (_name, raw, expected) => {
    expect(normalizeTag(raw)).toBe(expected);
  });
});

describe('cleanTags', () => {
  const many = Array.from({ length: 25 }, (_, n) => `tag ${n}`);

  it.each<[string, string[], string[], number]>([
    ['nothing', [], [], 0],
    ['clean tags', ['soup', 'stew'], ['soup', 'stew'], 0],
    ['repeats after cleaning', ['Soup', ' soup', 'SOUP'], ['soup'], 0],
    ['blank entries', ['', '  ', 'soup'], ['soup'], 0],
    ['an invalid tag', ['soup', 'a'.repeat(41), 'x,y'], ['soup'], 2],
    ['more than the limit', many, many.slice(0, TAG_LIMITS.tags), 5],
  ])('with %s', (_name, raw, tags, dropped) => {
    expect(cleanTags(raw)).toEqual({ tags, dropped });
  });
});

describe('splitTagText and joinTags', () => {
  it.each<[string, string[]]>([
    ['', []],
    ['soup', ['soup']],
    ['soup, stew', ['soup', ' stew']],
    [' , soup,, ', [' soup']],
  ])('splits %j', (text, parts) => {
    expect(splitTagText(text)).toEqual(parts);
  });

  it('joins with a comma and a space, so the parts read back the same', () => {
    const tags = ['soup', 'main dish'];
    expect(joinTags(tags)).toBe('soup, main dish');
    expect(cleanTags(splitTagText(joinTags(tags))).tags).toEqual(tags);
  });
});
