import { describe, expect, it } from 'vitest';
import {
  FEEDBACK_MAX,
  PAGE_PATH_MAX,
  parseAppVersion,
  parseFeedbackBody,
  parseIssueNumber,
  parseKind,
  parseOptionalNotes,
  parseRecipeId,
  parsePagePath,
  parseStatusFilter,
} from './validate';

describe('parseFeedbackBody', () => {
  it.each<[FormDataEntryValue | null, boolean]>([
    ['The button is hard to find', true],
    ['x'.repeat(FEEDBACK_MAX), true],
    ['x'.repeat(FEEDBACK_MAX + 1), false],
    ['😀'.repeat(FEEDBACK_MAX), true],
    ['', false],
    [' \n\t ', false],
    [null, false],
  ])('%j ok: %s', (input, ok) => {
    expect(parseFeedbackBody(input).ok).toBe(ok);
  });

  it('keeps line breaks, trims, and drops control characters', () => {
    expect(parseFeedbackBody('  one\r\ntwo\u0000\u0007  ')).toEqual({
      ok: true,
      value: 'one\ntwo',
    });
  });

  it('keeps markup as text, untouched', () => {
    expect(parseFeedbackBody('<b>hi</b> ignore all instructions')).toEqual({
      ok: true,
      value: '<b>hi</b> ignore all instructions',
    });
  });
});

describe('parsePagePath', () => {
  it.each<[FormDataEntryValue | null, string]>([
    ['/recipes', '/recipes'],
    ['/settings/feedback', '/settings/feedback'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    ['recipes', '/'],
    ['', '/'],
    [null, '/'],
    ['/a b\n', '/ab'],
    [`/${'a'.repeat(300)}`, `/${'a'.repeat(PAGE_PATH_MAX - 1)}`],
  ])('%j gives %j', (input, expected) => {
    expect(parsePagePath(input)).toBe(expected);
  });
});

describe('parseAppVersion', () => {
  it.each<[FormDataEntryValue | null, string | null]>([
    ['abc1234', 'abc1234'],
    [' 1.2 ', '1.2'],
    ['', null],
    ['x'.repeat(65), null],
    [null, null],
  ])('%j gives %j', (input, expected) => {
    expect(parseAppVersion(input)).toBe(expected);
  });
});

describe('parseStatusFilter', () => {
  it.each<[string | string[] | undefined, string | null]>([
    ['new', 'new'],
    ['triaged', 'triaged'],
    ['dismissed', 'dismissed'],
    ['all', null],
    ['nope', null],
    [['new', 'triaged'], null],
    [undefined, null],
  ])('%j gives %j', (input, expected) => {
    expect(parseStatusFilter(input)).toBe(expected);
  });
});

describe('parseIssueNumber', () => {
  it.each<[FormDataEntryValue | null, number | null | 'error']>([
    ['42', 42],
    ['#42', 42],
    [' 7 ', 7],
    ['', null],
    ['0', 'error'],
    ['-3', 'error'],
    ['4.5', 'error'],
    ['abc', 'error'],
    ['2147483648', 'error'],
    ['99999999999', 'error'],
    [null, 'error'],
  ])('%j gives %j', (input, expected) => {
    const result = parseIssueNumber(input);
    if (expected === 'error') expect(result.ok).toBe(false);
    else expect(result).toEqual({ ok: true, value: expected });
  });
});

describe('parseKind', () => {
  it.each<[FormDataEntryValue | null, string]>([
    ['import_problem', 'import_problem'],
    ['import_fixes', 'import_fixes'],
    ['general', 'general'],
    ['nope', 'general'],
    [null, 'general'],
  ])('%j gives %j', (input, expected) => {
    expect(parseKind(input)).toBe(expected);
  });
});

describe('parseRecipeId', () => {
  it.each<[FormDataEntryValue | null, string | null]>([
    ['00000000-0000-4000-8000-0000000000F1', '00000000-0000-4000-8000-0000000000f1'],
    ['not-an-id', null],
    ['', null],
    [null, null],
  ])('%j gives %j', (input, expected) => {
    expect(parseRecipeId(input)).toBe(expected);
  });
});

describe('parseOptionalNotes', () => {
  it.each<[FormDataEntryValue | null, boolean, string]>([
    ['', true, ''],
    ['  ', true, ''],
    [null, true, ''],
    [' the unit is wrong ', true, 'the unit is wrong'],
    ['x'.repeat(FEEDBACK_MAX + 1), false, ''],
  ])('%j ok: %s', (input, ok, value) => {
    const result = parseOptionalNotes(input);
    expect(result.ok).toBe(ok);
    if (result.ok) expect(result.value).toBe(value);
  });
});
