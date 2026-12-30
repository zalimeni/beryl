import { describe, expect, it } from 'vitest';
import { isEdited, mergeForReplace, needsAsk, wantsPicture, type ExistingRecipe } from './replace';
import type { RecipeInput } from '../validate';

const T0 = '2026-11-01T10:00:00Z';

describe('isEdited', () => {
  it.each<[string, Parameters<typeof isEdited>[0], boolean]>([
    [
      'never saved by a person',
      { createdAt: T0, reviewedAt: null, editedAt: null, hasLineWork: false },
      false,
    ],
    [
      'saved once, in the same moment it was made',
      { createdAt: T0, reviewedAt: T0, editedAt: null, hasLineWork: false },
      false,
    ],
    [
      'saved again later',
      { createdAt: T0, reviewedAt: '2026-11-01T10:05:00Z', editedAt: null, hasLineWork: false },
      true,
    ],
    [
      'a line fixed or reported',
      { createdAt: T0, reviewedAt: null, editedAt: null, hasLineWork: true },
      true,
    ],
    [
      'both',
      { createdAt: T0, reviewedAt: '2026-11-02T10:00:00Z', editedAt: null, hasLineWork: true },
      true,
    ],
  ])('%s', (_name, recipe, expected) => {
    expect(isEdited(recipe)).toBe(expected);
  });
});

describe('isEdited fails closed', () => {
  it.each<[string, string | null, string]>([
    ['an unreadable reviewed time', 'not a time', T0],
    ['an unreadable created time', T0, ''],
  ])('%s counts as edited', (_name, reviewedAt, createdAt) => {
    expect(isEdited({ createdAt, reviewedAt, editedAt: null, hasLineWork: false })).toBe(true);
  });
});

describe('needsAsk (bulk imports)', () => {
  it.each<[string, Parameters<typeof needsAsk>[0], boolean]>([
    [
      'never saved by a person',
      { createdAt: T0, reviewedAt: null, editedAt: null, hasLineWork: false },
      false,
    ],
    [
      'saved once in the editor or by a link import',
      { createdAt: T0, reviewedAt: T0, editedAt: null, hasLineWork: false },
      true,
    ],
    [
      'saved again',
      { createdAt: T0, reviewedAt: '2026-11-02T10:00:00Z', editedAt: null, hasLineWork: false },
      true,
    ],
    ['a line fixed', { createdAt: T0, reviewedAt: null, editedAt: null, hasLineWork: true }, true],
    [
      'an unreadable time',
      { createdAt: 'x', reviewedAt: null, editedAt: null, hasLineWork: false },
      false,
    ],
  ])('%s', (_name, recipe, expected) => {
    expect(needsAsk(recipe)).toBe(expected);
  });
});

describe('wantsPicture', () => {
  it.each([
    [null, true],
    ['r1/abcdef0123456789.webp', false],
  ])('a recipe with picture %s: %s', (imagePath, expected) => {
    expect(wantsPicture({ imagePath })).toBe(expected);
  });
});

const existing = (over: Partial<ExistingRecipe> = {}): ExistingRecipe => ({
  id: 'r1',
  title: 'Old',
  sourceName: 'Old Site',
  sourceUrl: 'https://old.example/',
  imagePath: null,
  createdAt: T0,
  reviewedAt: null,
  notes: null,
  status: 'keep',
  role: 'either',
  unattendedMinutes: null,
  excludeFromFixtures: false,
  tags: [],
  courses: [],
  editedAt: null,
  hasLineWork: false,
  ...over,
});

const imported = (over: Partial<RecipeInput> = {}): RecipeInput => ({
  title: 'New',
  sourceName: 'New Site',
  sourceUrl: 'https://new.example/',
  servings: 4,
  activeMinutes: 20,
  unattendedMinutes: null,
  role: 'either',
  status: 'to_try',
  notes: null,
  ingredients: '1 egg',
  steps: 'Cook.',
  tags: [],
  courses: [],
  excludeFromFixtures: false,
  ...over,
});

describe('mergeForReplace', () => {
  it('takes the import fields and keeps status, role, and the privacy switch', () => {
    const merged = mergeForReplace(
      existing({ status: 'keep', role: 'quick', excludeFromFixtures: true }),
      imported(),
    );
    expect(merged).toMatchObject({
      title: 'New',
      sourceName: 'New Site',
      sourceUrl: 'https://new.example/',
      servings: 4,
      activeMinutes: 20,
      ingredients: '1 egg',
      steps: 'Cook.',
      status: 'keep',
      role: 'quick',
      excludeFromFixtures: true,
    });
  });

  it.each<[string, Partial<ExistingRecipe>, Partial<RecipeInput>, string | null]>([
    ['keeps the notes it has', { notes: 'Mine' }, { notes: 'Theirs' }, 'Mine'],
    ['takes the import notes when it has none', { notes: null }, { notes: 'Theirs' }, 'Theirs'],
    ['treats blank notes as none', { notes: '  ' }, { notes: 'Theirs' }, 'Theirs'],
    ['keeps no notes when neither has any', { notes: null }, { notes: null }, null],
  ])('%s', (_name, saved, file, notes) => {
    expect(mergeForReplace(existing(saved), imported(file)).notes).toBe(notes);
  });

  it('adds tags and courses without losing the ones already there', () => {
    const merged = mergeForReplace(
      existing({ tags: ['kids', 'soup'], courses: ['main'] }),
      imported({ tags: ['soup', 'winter'], courses: ['side', 'main'] }),
    );
    expect(merged.tags).toEqual(['kids', 'soup', 'winter']);
    expect(merged.courses).toEqual(['main', 'side']);
  });

  it('keeps an unattended time the import does not give', () => {
    expect(mergeForReplace(existing({ unattendedMinutes: 45 }), imported()).unattendedMinutes).toBe(
      45,
    );
  });
});
