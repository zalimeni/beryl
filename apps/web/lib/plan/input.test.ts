import { describe, expect, it } from 'vitest';
import {
  parseAddExtraInput,
  parseAddInput,
  parseBatchInput,
  parseLeftoversInput,
  parseRemoveInput,
  parseSwapInput,
} from './input';

const RECIPE = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const ENTRY = '4a2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe('parseAddInput', () => {
  it('reads a day, a kind, and a recipe', () => {
    expect(parseAddInput(form({ on: '2026-11-18', slot: 'leftovers', recipe_id: RECIPE }))).toEqual(
      { ok: true, value: { plannedOn: '2026-11-18', slot: 'leftovers', recipeId: RECIPE } },
    );
  });

  it.each([
    ['no day', { slot: 'leftovers', recipe_id: RECIPE }],
    ['an impossible day', { on: '2026-02-30', slot: 'leftovers', recipe_id: RECIPE }],
    ['a day out of range', { on: '2300-01-01', slot: 'leftovers', recipe_id: RECIPE }],
    ['a bad recipe id', { on: '2026-11-18', slot: 'leftovers', recipe_id: 'nope' }],
    ['an unknown kind', { on: '2026-11-18', slot: 'brunch', recipe_id: RECIPE }],
    ['no kind', { on: '2026-11-18', recipe_id: RECIPE }],
  ])('rejects %s', (_name, fields) => {
    expect(parseAddInput(form(fields)).ok).toBe(false);
  });
});

describe('parseAddInput with a note', () => {
  const base = { on: '2026-11-18', slot: 'weeknight_meal' };

  it.each([
    ['text', { ...base, note: 'Order in pizza' }, 'Order in pizza', 'weeknight_meal'],
    [
      'padded text',
      { ...base, note: '  Dinner at Allison ' },
      'Dinner at Allison',
      'weeknight_meal',
    ],
    ['the Day off button', { ...base, day_off: '1', note: '' }, 'Day off', 'weeknight_meal'],
    ['120 characters', { ...base, note: 'a'.repeat(120) }, 'a'.repeat(120), 'weeknight_meal'],
    [
      'leftovers text',
      { ...base, slot: 'leftovers', note: 'Takeaway curry' },
      'Takeaway curry',
      'leftovers',
    ],
    ['frozen text', { ...base, slot: 'frozen', note: 'Soup' }, 'Soup', 'frozen'],
    ['markup, kept as typed', { ...base, note: '<b>x</b>' }, '<b>x</b>', 'weeknight_meal'],
  ])('reads %s', (_name, fields, note, slot) => {
    expect(parseAddInput(form(fields))).toEqual({
      ok: true,
      value: { plannedOn: '2026-11-18', slot, note },
    });
  });

  it.each([
    ['an empty note', { ...base, note: '' }],
    ['a blank note', { ...base, note: '   ' }],
    ['121 characters', { ...base, note: 'a'.repeat(121) }],
    ['a line break', { ...base, note: 'a\nb' }],
    ['a recipe as well', { ...base, note: 'x', recipe_id: RECIPE }],
    ['a prep session', { ...base, slot: 'prep_session', note: 'x' }],
    ['Day off outside a weeknight', { ...base, slot: 'frozen', day_off: '1' }],
    ['an unknown kind', { ...base, slot: 'brunch', note: 'x' }],
    ['no day', { slot: 'frozen', note: 'x' }],
  ])('rejects %s', (_name, fields) => {
    expect(parseAddInput(form(fields)).ok).toBe(false);
  });

  it('accepts a frozen recipe', () => {
    expect(parseAddInput(form({ on: '2026-11-18', slot: 'frozen', recipe_id: RECIPE })).ok).toBe(
      true,
    );
  });
});

describe('parseSwapInput step fields', () => {
  it.each([
    ['no step', { swap: ENTRY, recipe_id: RECIPE }, { leftoversStep: false, keepLeftovers: false }],
    [
      'step, ticked, with a batch',
      { swap: ENTRY, recipe_id: RECIPE, leftovers_step: '1', keep_leftovers: '1', batch: '3' },
      { leftoversStep: true, keepLeftovers: true, batch: 3 },
    ],
    [
      'step, unticked',
      { swap: ENTRY, recipe_id: RECIPE, leftovers_step: '1', batch: '0.5' },
      { leftoversStep: true, keepLeftovers: false, batch: 0.5 },
    ],
    [
      'a tick with no step is ignored',
      { swap: ENTRY, recipe_id: RECIPE, keep_leftovers: '1' },
      { leftoversStep: false, keepLeftovers: false },
    ],
  ])('%s', (_name, fields, expected) => {
    const parsed = parseSwapInput(form(fields));
    expect(parsed).toMatchObject({ ok: true, value: expected });
  });

  it.each(['5', '', 'abc'])('refuses the batch %j', (batch) => {
    expect(parseSwapInput(form({ swap: ENTRY, recipe_id: RECIPE, batch })).ok).toBe(false);
  });

  it('reads the leftovers the step showed and refuses a bad id', () => {
    const data = form({ swap: ENTRY, recipe_id: RECIPE, leftovers_step: '1' });
    data.append('leftover_id', ENTRY);
    expect(parseSwapInput(data)).toMatchObject({ ok: true, value: { shownLeftovers: [ENTRY] } });
    data.append('leftover_id', 'nope');
    expect(parseSwapInput(data).ok).toBe(false);
  });
});

describe('parseSwapInput', () => {
  it.each([
    [{ swap: ENTRY, recipe_id: RECIPE }, true],
    [{ swap: 'nope', recipe_id: RECIPE }, false],
    [{ swap: ENTRY }, false],
  ])('%j gives ok %s', (fields, ok) => {
    expect(parseSwapInput(form(fields)).ok).toBe(ok);
  });
});

describe('parseLeftoversInput', () => {
  it.each([
    [{ entry_id: ENTRY, on: '2026-11-28' }, true],
    [{ entry_id: ENTRY, on: '2026-02-30' }, false],
    [{ entry_id: ENTRY, on: '' }, false],
    [{ entry_id: 'nope', on: '2026-11-28' }, false],
    [{ on: '2026-11-28' }, false],
  ])('%j gives ok %s', (fields, ok) => {
    expect(parseLeftoversInput(form(fields)).ok).toBe(ok);
  });
});

describe('parseRemoveInput', () => {
  it.each([
    [{ entry_id: ENTRY }, true],
    [{ entry_id: '' }, false],
    [{}, false],
  ])('%j gives ok %s', (fields, ok) => {
    expect(parseRemoveInput(form(fields)).ok).toBe(ok);
  });
});

describe('parseAddExtraInput', () => {
  it('reads a meal and a recipe', () => {
    expect(parseAddExtraInput(form({ meal: ENTRY, recipe_id: RECIPE }))).toEqual({
      ok: true,
      value: { mealId: ENTRY, recipeId: RECIPE },
    });
  });

  it.each([
    ['no meal', { recipe_id: RECIPE }],
    ['a bad meal id', { meal: 'nope', recipe_id: RECIPE }],
    ['no recipe', { meal: ENTRY }],
    ['a bad recipe id', { meal: ENTRY, recipe_id: 'nope' }],
  ])('rejects %s', (_name, fields) => {
    expect(parseAddExtraInput(form(fields)).ok).toBe(false);
  });
});

describe('parseBatchInput', () => {
  it.each([
    ['0.5', 0.5],
    ['1', 1],
    ['2', 2],
    ['3', 3],
    ['4', 4],
  ])('reads batch %s', (batch, expected) => {
    expect(parseBatchInput(form({ entry_id: ENTRY, batch }))).toEqual({
      ok: true,
      value: { entryId: ENTRY, batch: expected },
    });
  });

  it.each([
    ['no batch', { entry_id: ENTRY }],
    ['batch 5', { entry_id: ENTRY, batch: '5' }],
    ['batch 1.5', { entry_id: ENTRY, batch: '1.5' }],
    ['batch zero', { entry_id: ENTRY, batch: '0' }],
    ['batch text', { entry_id: ENTRY, batch: 'two' }],
    ['no entry', { batch: '2' }],
    ['a bad entry', { entry_id: 'nope', batch: '2' }],
  ])('rejects %s', (_name, fields) => {
    expect(parseBatchInput(form(fields)).ok).toBe(false);
  });
});
