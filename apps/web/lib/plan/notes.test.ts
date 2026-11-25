import { describe, expect, it } from 'vitest';
import { PLAN_SLOTS } from './options';
import {
  NOTE_MAX,
  canHoldNote,
  canonicalNote,
  cleanNote,
  isNote,
  noteKey,
  noteKindLabel,
  suggestNotes,
} from './notes';

describe('cleanNote', () => {
  it.each([
    ['Day off', 'Day off'],
    ['  Order in pizza  ', 'Order in pizza'],
    ['a', 'a'],
    ['é'.repeat(NOTE_MAX), 'é'.repeat(NOTE_MAX)],
    ['<i>text</i>', '<i>text</i>'],
    ['Order   in  pizza', 'Order in pizza'],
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

const earlier = [
  { note: 'order in pizza', plannedOn: '2026-11-02' },
  { note: 'Order in pizza', plannedOn: '2026-11-10' },
  { note: 'Dinner at Allison', plannedOn: '2026-11-20' },
  { note: 'Day off', plannedOn: '2026-11-21' },
  { note: 'Pizza night at Sam', plannedOn: '2026-11-05' },
];

describe('noteKey', () => {
  it.each([
    ['Order in pizza', 'order in pizza'],
    ['  ORDER   in\tpizza ', 'order in pizza'],
    ['a', 'a'],
  ])('%j is %j', (raw, key) => {
    expect(noteKey(raw)).toBe(key);
  });
});

describe('suggestNotes', () => {
  it.each([
    [
      'nothing typed: distinct, newest first, no Day off',
      '',
      ['Dinner at Allison', 'Order in pizza', 'Pizza night at Sam'],
    ],
    ['case ignored', 'PIZZA', ['Order in pizza', 'Pizza night at Sam']],
    ['spaces ignored', '  order   in ', ['Order in pizza']],
    ['no match', 'sushi', []],
    ['Day off is left to its button', 'day', []],
  ])('%s', (_name, typed, expected) => {
    expect(suggestNotes(earlier, typed)).toEqual(expected);
  });

  it('offers the newest spelling of a repeated note', () => {
    expect(suggestNotes(earlier, 'order')).toEqual(['Order in pizza']);
  });

  it('cuts to the limit', () => {
    expect(suggestNotes(earlier, '', 2)).toEqual(['Dinner at Allison', 'Order in pizza']);
  });
});

describe('canonicalNote', () => {
  it.each([
    ['an exact earlier note', 'Order in pizza', 'Order in pizza'],
    ['a different case', 'ORDER IN PIZZA', 'Order in pizza'],
    ['the newest earlier spelling when none is exact', 'oRdEr In PiZzA', 'Order in pizza'],
    ['a cleaned spacing variant', 'Dinner at Allison', 'Dinner at Allison'],
    ['a new note', 'Sushi night', 'Sushi night'],
    ['a part of an earlier note', 'Order in', 'Order in'],
  ])('%s', (_name, note, expected) => {
    expect(canonicalNote(note, earlier)).toBe(expected);
  });

  it('prefers an exact earlier match over a newer spelling', () => {
    expect(canonicalNote('order in pizza', earlier)).toBe('order in pizza');
  });

  it('keeps the note when there is no history', () => {
    expect(canonicalNote('Day off', [])).toBe('Day off');
  });
});
