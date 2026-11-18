import { describe, expect, it } from 'vitest';
import {
  parseCookedTodayInput,
  parseLogInput,
  parseMarkPlannedInput,
  parseUndoInput,
} from './input';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const BAD = { ok: false, message: 'That did not work. Reload the page and try again.' };

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe('cooked-log forms', () => {
  it.each([
    ['mark planned', parseMarkPlannedInput, { entry_id: ID }, { ok: true, value: { entryId: ID } }],
    ['mark planned, bad id', parseMarkPlannedInput, { entry_id: 'x' }, BAD],
    ['mark planned, no id', parseMarkPlannedInput, {}, BAD],
    [
      'log',
      parseLogInput,
      { on: '2026-11-17', recipe_id: ID },
      { ok: true, value: { cookedOn: '2026-11-17', recipeId: ID } },
    ],
    ['log, bad date', parseLogInput, { on: '2026-13-01', recipe_id: ID }, BAD],
    ['log, no recipe', parseLogInput, { on: '2026-11-17' }, BAD],
    [
      'cooked today',
      parseCookedTodayInput,
      { recipe_id: ID },
      { ok: true, value: { recipeId: ID } },
    ],
    ['cooked today, bad id', parseCookedTodayInput, { recipe_id: '1' }, BAD],
    ['undo', parseUndoInput, { cooked_id: ID }, { ok: true, value: { cookedId: ID } }],
    ['undo, bad id', parseUndoInput, { cooked_id: '' }, BAD],
  ] as const)('%s', (_name, parse, fields, expected) => {
    expect(parse(form(fields))).toEqual(expected);
  });
});
