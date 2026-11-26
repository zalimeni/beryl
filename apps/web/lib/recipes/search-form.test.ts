import { describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, type RecipeFilters } from './filters';
import {
  liveSearchHref,
  liveSearchText,
  moveActive,
  searchFormValues,
  submitsOnChange,
  syncFields,
} from './search-form';

const defaults: RecipeFilters = {
  q: '',
  status: 'active',
  role: null,
  maxActive: null,
  reviewed: null,
  tag: null,
  course: null,
  select: false,
  limit: PAGE_SIZE,
};

describe('submitsOnChange', () => {
  it.each([
    ['SELECT', true],
    ['select', true],
    ['INPUT', false],
    ['TEXTAREA', false],
    ['BUTTON', false],
  ])('for a %s is %j', (tagName, expected) => {
    expect(submitsOnChange({ tagName })).toBe(expected);
  });
});

describe('searchFormValues', () => {
  it.each([
    [
      'the defaults',
      defaults,
      { q: '', status: 'active', role: '', maxActive: '', reviewed: '', course: '' },
    ],
    [
      'every filter',
      {
        ...defaults,
        q: 'soup',
        status: 'keep',
        role: 'quick',
        maxActive: 30,
        reviewed: 'no',
        course: 'side',
      } as const,
      {
        q: 'soup',
        status: 'keep',
        role: 'quick',
        maxActive: '30',
        reviewed: 'no',
        course: 'side',
      },
    ],
    [
      'a zero maximum',
      { ...defaults, maxActive: 0 },
      { q: '', status: 'active', role: '', maxActive: '0', reviewed: '', course: '' },
    ],
  ])('for %s gives %j', (_label, filters, expected) => {
    expect(searchFormValues(filters)).toEqual(expected);
  });
});

describe('syncFields', () => {
  const fields = () => ({
    q: { value: 'old' },
    status: { value: 'all' },
    role: { value: '' },
    maxActive: { value: '15' },
    reviewed: { value: 'no' },
    course: { value: 'main' },
  });

  it('sets only the fields that differ', () => {
    const form = fields();
    const same = vi.fn();
    Object.defineProperty(form.role, 'value', { get: () => '', set: same });
    syncFields((name) => form[name], {
      q: '',
      status: 'active',
      role: '',
      maxActive: '',
      reviewed: '',
      course: '',
    });
    expect(form.q.value).toBe('');
    expect(form.reviewed.value).toBe('');
    expect(form.status.value).toBe('active');
    expect(form.maxActive.value).toBe('');
    expect(form.course.value).toBe('');
    expect(same).not.toHaveBeenCalled();
  });

  it('skips a field that is not in the form', () => {
    const form = fields();
    expect(() =>
      syncFields((name) => (name === 'q' ? null : form[name]), {
        q: 'x',
        status: 'all',
        role: '',
        maxActive: '15',
        reviewed: 'no',
        course: 'main',
      }),
    ).not.toThrow();
    expect(form.q.value).toBe('old');
  });
});

describe('liveSearchHref', () => {
  it.each<[string, [string, string][], Record<string, string>, string]>([
    [
      'nothing set',
      [
        ['q', ''],
        ['status', ''],
      ],
      {},
      '/recipes',
    ],
    [
      'fields kept, empties dropped',
      [
        ['q', 'leek'],
        ['role', ''],
        ['status', 'all'],
      ],
      {},
      '/recipes?q=leek&status=all',
    ],
    [
      'an override replaces a field',
      [
        ['q', 'chic'],
        ['course', 'dinner'],
      ],
      { q: 'chicken' },
      '/recipes?course=dinner&q=chicken',
    ],
    [
      'an empty override removes it',
      [
        ['q', 'chic'],
        ['tag', 'soup'],
      ],
      { q: '' },
      '/recipes?tag=soup',
    ],
    ['a new filter is added', [['q', 'leek']], { tag: 'soup' }, '/recipes?q=leek&tag=soup'],
    ['text is encoded', [['q', 'a&b c']], {}, '/recipes?q=a%26b+c'],
  ])('%s', (_name, fields, overrides, expected) => {
    expect(liveSearchHref(fields, overrides)).toBe(expected);
  });
});

describe('liveSearchText', () => {
  it.each([
    ['', ''],
    ['  leek   potato ', 'leek potato'],
    ['chick', 'chick'],
  ])('%j is %j', (text, expected) => {
    expect(liveSearchText(text)).toBe(expected);
  });
});

describe('moveActive', () => {
  it.each<[number, number, 'ArrowDown' | 'ArrowUp', number]>([
    [-1, 0, 'ArrowDown', -1],
    [-1, 3, 'ArrowDown', 0],
    [0, 3, 'ArrowDown', 1],
    [2, 3, 'ArrowDown', 0],
    [-1, 3, 'ArrowUp', 2],
    [0, 3, 'ArrowUp', 2],
    [2, 3, 'ArrowUp', 1],
  ])('from %i of %i, %s goes to %i', (current, count, key, expected) => {
    expect(moveActive(current, count, key)).toBe(expected);
  });
});
