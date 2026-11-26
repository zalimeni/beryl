import type { PaprikaFields } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { paprikaSourceText } from './paprika-text';

const fields = (over: Partial<PaprikaFields> = {}): PaprikaFields => ({
  name: 'Lentil soup',
  ingredients: '1 cup lentils\n2 carrots',
  directions: 'Soften the onion.\nAdd the lentils.',
  notes: 'Better the next day.',
  description: null,
  servings: '4',
  prep_time: '10 min',
  cook_time: '40 min',
  total_time: null,
  source: 'Example Kitchen',
  source_url: 'https://recipes.example/soup',
  categories: ['Soup', 'Winter'],
  ...over,
});

describe('paprikaSourceText', () => {
  it('writes the export fields as readable Markdown', () => {
    expect(paprikaSourceText(fields())).toBe(
      [
        '# Lentil soup',
        '',
        'Source: Example Kitchen',
        'Source address: https://recipes.example/soup',
        'Servings: 4',
        'Prep time: 10 min',
        'Cook time: 40 min',
        'Categories: Soup, Winter',
        '',
        '## Ingredients',
        '',
        '1 cup lentils',
        '2 carrots',
        '',
        '## Directions',
        '',
        'Soften the onion.',
        'Add the lentils.',
        '',
        '## Notes',
        '',
        'Better the next day.',
      ].join('\n'),
    );
  });

  it.each<[string, Partial<PaprikaFields>, string[], string[]]>([
    ['empty fields', { notes: '', description: '   ', source: null }, [], ['## Notes', 'Source:']],
    ['a numeric servings value', { servings: 6 }, ['Servings: 6'], []],
    ['a description', { description: 'A thick soup.' }, ['## Description', 'A thick soup.'], []],
    ['markup in a field', { notes: '<script>x</script>' }, ['<script>x</script>'], []],
    ['a line that looks like a heading', { notes: '# Not a heading' }, ['\\# Not a heading'], []],
    ['stars in a field', { name: 'Mac * cheese' }, ['# Mac \\* cheese'], []],
  ])('handles %s', (_name, over, has, hasNot) => {
    const text = paprikaSourceText(fields(over));
    for (const part of has) expect(text).toContain(part);
    for (const part of hasNot) expect(text).not.toContain(part);
  });

  it('keeps no photo data, only the named fields', () => {
    const text = paprikaSourceText({
      ...fields(),
      photo_data: 'AAAA'.repeat(100),
    } as unknown as PaprikaFields);
    expect(text).not.toContain('AAAA');
  });

  it('cuts very long text at the limit and marks the cut', () => {
    const text = paprikaSourceText(fields({ directions: 'step\n'.repeat(60_000) }));
    expect(text.length).toBeLessThanOrEqual(100_000);
    expect(text).toMatch(/\[Cut here: the source is longer than 100000 characters\.\]$/);
  });
});
