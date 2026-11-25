import { describe, expect, it } from 'vitest';
import { PLAN_SLOTS } from './options';
import { NOTE_MAX, canHoldNote, cleanNote, isNote, noteKindLabel } from './notes';

describe('cleanNote', () => {
  it.each([
    ['Day off', 'Day off'],
    ['  Order in pizza  ', 'Order in pizza'],
    ['a', 'a'],
    ['é'.repeat(NOTE_MAX), 'é'.repeat(NOTE_MAX)],
    ['<i>text</i>', '<i>text</i>'],
  ])('keeps %j as %j', (raw, note) => {
    expect(cleanNote(raw)).toEqual({ ok: true, note });
  });

  it.each([
    ['empty', ''],
    ['blank', ' \t '],
    ['too long', 'a'.repeat(NOTE_MAX + 1)],
    ['a line break', 'a\nb'],
    ['a null character', 'a\u0000b'],
  ])('refuses %s with a plain message', (_name, raw) => {
    const result = cleanNote(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toMatch(/!/);
  });
});

describe('kinds', () => {
  it.each(PLAN_SLOTS.map((slot) => [slot, slot !== 'prep_session'] as const))(
    '%s can hold a note: %s',
    (slot, expected) => {
      expect(canHoldNote(slot)).toBe(expected);
    },
  );

  it.each([
    ['weeknight_meal', 'Weeknight meal', 'Not cooking'],
    ['frozen', 'Frozen', 'Frozen'],
    ['leftovers', 'Leftovers', 'Leftovers'],
  ] as const)('labels a %s note', (slot, label, expected) => {
    expect(noteKindLabel(slot, label)).toBe(expected);
  });

  it.each([
    [{ recipeId: null }, true],
    [{ recipeId: 'r' }, false],
  ])('isNote(%j) is %s', (entry, expected) => {
    expect(isNote(entry)).toBe(expected);
  });
});
