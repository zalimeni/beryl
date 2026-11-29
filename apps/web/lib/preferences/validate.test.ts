import { describe, expect, it } from 'vitest';
import {
  echoValues,
  parseHouseholdForm,
  parseIdForm,
  parseNoteForm,
  parsePreferenceEditForm,
  parsePreferenceForm,
  parseTogglePreferenceForm,
} from './validate';

const uuid = '00000000-0000-4000-8000-000000000001';

function form(values: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
  }
  return data;
}

// A complete, valid submission. The numbers are arbitrary test values.
const validHousehold = {
  adults: '2',
  children: '1',
  minServings: '4',
  activeMinutesLimit: '30',
  cookingDays: ['1', '3'],
  planningDay: '7',
  timezone: 'Pacific/Auckland',
  optionCount: '4',
  recencyWindowDays: '14',
  stockCheckDays: '7',
};

describe('parseHouseholdForm', () => {
  it('parses a complete form', () => {
    expect(parseHouseholdForm(form(validHousehold))).toEqual({
      ok: true,
      data: {
        adults: 2,
        children: 1,
        minServings: 4,
        activeMinutesLimit: 30,
        cookingDays: [1, 3],
        planningDay: 7,
        timezone: 'Pacific/Auckland',
        optionCount: 4,
        recencyWindowDays: 14,
        stockCheckDays: 7,
        askLeftovers: false,
        stockMode: 'smart',
      },
    });
  });

  it('saves empty optional fields as null', () => {
    const result = parseHouseholdForm(
      form({
        ...validHousehold,
        adults: '',
        children: '  ',
        minServings: '',
        activeMinutesLimit: '',
        planningDay: '',
        timezone: '  ',
        cookingDays: [],
      }),
    );
    expect(result).toEqual({
      ok: true,
      data: {
        adults: null,
        children: null,
        minServings: null,
        activeMinutesLimit: null,
        cookingDays: [],
        planningDay: null,
        timezone: null,
        optionCount: 4,
        recencyWindowDays: 14,
        stockCheckDays: 7,
        askLeftovers: false,
        stockMode: 'smart',
      },
    });
  });

  it('treats missing optional fields as empty', () => {
    const result = parseHouseholdForm(
      form({ optionCount: '3', recencyWindowDays: '7', stockCheckDays: '30' }),
    );
    expect(result).toEqual({
      ok: true,
      data: {
        adults: null,
        children: null,
        minServings: null,
        activeMinutesLimit: null,
        cookingDays: [],
        planningDay: null,
        timezone: null,
        optionCount: 3,
        recencyWindowDays: 7,
        stockCheckDays: 30,
        askLeftovers: false,
        stockMode: 'smart',
      },
    });
  });

  it('sorts cooking days and drops repeats', () => {
    const result = parseHouseholdForm(
      form({ ...validHousehold, cookingDays: ['5', '2', '5', '7'] }),
    );
    expect(result).toMatchObject({ ok: true, data: { cookingDays: [2, 5, 7] } });
  });

  it.each([
    ['UTC', 'UTC'],
    ['America/New_York', 'America/New_York'],
    ['  Europe/London  ', 'Europe/London'],
    ['', null],
    ['   ', null],
    ['america/new_york', 'America/New_York'],
    ['Asia/Kolkata', 'Asia/Calcutta'],
    ['US/Pacific', 'America/Los_Angeles'],
    ['Etc/UTC', 'UTC'],
  ])('reads the time zone %j as %j', (value, expected) => {
    expect(parseHouseholdForm(form({ ...validHousehold, timezone: value }))).toMatchObject({
      ok: true,
      data: { timezone: expected },
    });
  });

  it.each([
    ['a made-up name', 'Mars/Olympus_Mons'],
    ['a UTC offset', '+05:00'],
    ['text that looks like SQL', `UTC'; drop table x; --`],
    ['a very long string', 'x'.repeat(5000)],
  ])('rejects the time zone given as %s', (_name, value) => {
    expect(parseHouseholdForm(form({ ...validHousehold, timezone: value }))).toEqual({
      ok: false,
      errors: { timezone: 'Choose a time zone from the list, or leave it empty for UTC.' },
    });
  });

  it('accepts zero adults and children', () => {
    expect(
      parseHouseholdForm(form({ ...validHousehold, adults: '0', children: '0' })),
    ).toMatchObject({
      ok: true,
      data: { adults: 0, children: 0 },
    });
  });

  it.each([
    ['adults', '-1', 'Adults must be a whole number of 0 or more.'],
    ['adults', '1.5', 'Adults must be a whole number of 0 or more.'],
    ['adults', 'two', 'Adults must be a whole number of 0 or more.'],
    ['adults', '1e3', 'Adults must be a whole number of 0 or more.'],
    ['adults', '99999999999', 'Adults must be a whole number of 0 or more.'],
    ['children', '-1', 'Children must be a whole number of 0 or more.'],
    ['minServings', '0', 'Minimum servings must be a whole number of 1 or more.'],
    ['activeMinutesLimit', '0', 'Active time limit must be a whole number of 1 or more.'],
    ['activeMinutesLimit', '-5', 'Active time limit must be a whole number of 1 or more.'],
    ['planningDay', '0', 'Choose a weekday for the planning day.'],
    ['planningDay', '8', 'Choose a weekday for the planning day.'],
    ['planningDay', 'monday', 'Choose a weekday for the planning day.'],
    ['optionCount', '2', 'Choose a number from 3 to 5.'],
    ['optionCount', '6', 'Choose a number from 3 to 5.'],
    ['optionCount', '', 'Choose a number from 3 to 5.'],
    ['optionCount', 'many', 'Choose a number from 3 to 5.'],
    ['recencyWindowDays', '0', 'Recency window must be a whole number of 1 or more.'],
    ['recencyWindowDays', '', 'Enter recency window.'],
    ['stockCheckDays', '0', 'Choose a whole number of days from 1 to 90.'],
    ['stockCheckDays', '91', 'Choose a whole number of days from 1 to 90.'],
    ['stockCheckDays', '', 'Choose a whole number of days from 1 to 90.'],
    ['stockCheckDays', 'weekly', 'Choose a whole number of days from 1 to 90.'],
    ['stockCheckDays', '2.5', 'Choose a whole number of days from 1 to 90.'],
  ])('rejects %s = %j', (field, value, message) => {
    expect(parseHouseholdForm(form({ ...validHousehold, [field]: value }))).toEqual({
      ok: false,
      errors: { [field]: message },
    });
  });

  it.each([
    ['on', true],
    ['true', true],
    ['', false],
    ['off', false],
    [undefined, false],
  ])('reads the leftovers checkbox %j as %s', (value, expected) => {
    const fields: Record<string, string | string[]> = { ...validHousehold };
    if (value !== undefined) fields.askLeftovers = value;
    expect(parseHouseholdForm(form(fields))).toMatchObject({
      ok: true,
      data: { askLeftovers: expected },
    });
  });

  it.each([['1'], ['7'], ['90'], [' 30 ']])('accepts %j days between stock checks', (days) => {
    const result = parseHouseholdForm(form({ ...validHousehold, stockCheckDays: days }));
    expect(result).toMatchObject({ ok: true, data: { stockCheckDays: Number(days) } });
  });

  it.each([['0'], ['8'], ['x'], ['1.5']])('rejects the cooking day %j', (day) => {
    expect(parseHouseholdForm(form({ ...validHousehold, cookingDays: ['1', day] }))).toEqual({
      ok: false,
      errors: { cookingDays: 'Choose weekdays from the list.' },
    });
  });

  it('reports every bad field at once', () => {
    const result = parseHouseholdForm(
      form({ ...validHousehold, adults: '-1', optionCount: '9', planningDay: '0' }),
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        adults: 'Adults must be a whole number of 0 or more.',
        planningDay: 'Choose a weekday for the planning day.',
        optionCount: 'Choose a number from 3 to 5.',
      },
    });
  });

  it('rejects a file where text is expected', () => {
    const data = form(validHousehold);
    data.set('adults', new Blob(['2']), 'adults.txt');
    expect(parseHouseholdForm(data)).toMatchObject({
      ok: false,
      errors: { adults: expect.any(String) },
    });
  });

  it('accepts a plain record as well as FormData', () => {
    expect(parseHouseholdForm({ ...validHousehold })).toMatchObject({ ok: true });
  });

  it('never echoes input in the errors', () => {
    const marker = 'marker-value-xyz';
    const result = parseHouseholdForm(form({ ...validHousehold, adults: marker }));
    expect(JSON.stringify(result)).not.toContain(marker);
  });
});

describe('parsePreferenceForm', () => {
  it('parses a rule with an ingredient and a rule type', () => {
    expect(
      parsePreferenceForm(
        form({
          ruleText: '  Use less of this  ',
          ingredient: '  Test   Item ',
          ruleType: 'reduce',
        }),
      ),
    ).toEqual({
      ok: true,
      data: { ruleText: 'Use less of this', ingredient: 'test item', ruleType: 'reduce' },
    });
  });

  it('parses a rule with no ingredient and no rule type', () => {
    expect(parsePreferenceForm(form({ ruleText: 'A general rule' }))).toEqual({
      ok: true,
      data: { ruleText: 'A general rule', ingredient: null, ruleType: null },
    });
  });

  it('accepts an ingredient with no rule type', () => {
    expect(
      parsePreferenceForm(form({ ruleText: 'Note', ingredient: 'item', ruleType: '' })),
    ).toMatchObject({ ok: true, data: { ingredient: 'item', ruleType: null } });
  });

  it('accepts exactly 500 characters and counts characters, not bytes', () => {
    expect(parsePreferenceForm(form({ ruleText: 'x'.repeat(500) })).ok).toBe(true);
    expect(parsePreferenceForm(form({ ruleText: 'é'.repeat(500) })).ok).toBe(true);
    expect(parsePreferenceForm(form({ ruleText: '😀'.repeat(500) })).ok).toBe(true);
  });

  it.each([
    [{ ruleText: '' }, { ruleText: 'Enter the preference.' }],
    [{ ruleText: '   ' }, { ruleText: 'Enter the preference.' }],
    [{}, { ruleText: 'Enter the preference.' }],
    [{ ruleText: 'x'.repeat(501) }, { ruleText: 'The preference can be at most 500 characters.' }],
    [
      { ruleText: 'Rule', ruleType: 'reduce' },
      { ruleType: 'Choose an ingredient to use a rule type.' },
    ],
    [
      { ruleText: 'Rule', ingredient: '   ', ruleType: 'avoid_as_main' },
      { ruleType: 'Choose an ingredient to use a rule type.' },
    ],
    [
      { ruleText: 'Rule', ingredient: 'item', ruleType: 'remove' },
      { ruleType: 'Choose a rule type from the list.' },
    ],
    [
      { ruleText: 'Rule', ingredient: 'x'.repeat(201) },
      { ingredient: 'Choose an ingredient from the list.' },
    ],
  ])('rejects %j', (values, errors) => {
    expect(parsePreferenceForm(form(values))).toEqual({ ok: false, errors });
  });
});

describe('parsePreferenceEditForm', () => {
  it('requires a valid id', () => {
    expect(parsePreferenceEditForm(form({ id: uuid, ruleText: 'Rule' }))).toMatchObject({
      ok: true,
      data: { id: uuid },
    });
    expect(parsePreferenceEditForm(form({ id: 'nope', ruleText: 'Rule' }))).toEqual({
      ok: false,
      errors: { id: 'That item was not found.' },
    });
    expect(parsePreferenceEditForm(form({ ruleText: 'Rule' }))).toEqual({
      ok: false,
      errors: { id: 'That item was not found.' },
    });
  });

  it('applies the same rule type check', () => {
    expect(
      parsePreferenceEditForm(form({ id: uuid, ruleText: 'Rule', ruleType: 'reduce' })),
    ).toEqual({
      ok: false,
      errors: { ruleType: 'Choose an ingredient to use a rule type.' },
    });
  });
});

describe('parseTogglePreferenceForm', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('parses active = %s', (value, expected) => {
    expect(parseTogglePreferenceForm(form({ id: uuid, active: value }))).toEqual({
      ok: true,
      data: { id: uuid, active: expected },
    });
  });

  it.each([
    [{ id: uuid }],
    [{ id: uuid, active: 'yes' }],
    [{ active: 'true' }],
    [{ id: '1', active: 'true' }],
  ])('rejects %j', (values) => {
    expect(parseTogglePreferenceForm(form(values)).ok).toBe(false);
  });
});

describe('parseIdForm', () => {
  it('accepts a uuid and rejects anything else', () => {
    expect(parseIdForm(form({ id: uuid }))).toEqual({ ok: true, data: { id: uuid } });
    expect(parseIdForm(form({ id: "1' or '1'='1" })).ok).toBe(false);
    expect(parseIdForm(form({})).ok).toBe(false);
  });
});

describe('parseNoteForm', () => {
  it.each(['this_week', 'next_week'] as const)('parses a note for %s', (expiry) => {
    expect(parseNoteForm(form({ noteText: '  Short on time  ', expiry }))).toEqual({
      ok: true,
      data: { noteText: 'Short on time', expiry },
    });
  });

  it('does not accept a date from the browser', () => {
    // The server works out today from the household time zone.
    expect(
      parseNoteForm(form({ noteText: 'Note', expiry: 'this_week', today: '2026-11-16' })),
    ).toEqual({ ok: true, data: { noteText: 'Note', expiry: 'this_week' } });
  });

  it.each([
    [{ noteText: '', expiry: 'this_week' }, { noteText: 'Enter the note.' }],
    [{ noteText: '  ', expiry: 'this_week' }, { noteText: 'Enter the note.' }],
    [
      { noteText: 'x'.repeat(501), expiry: 'this_week' },
      { noteText: 'The note can be at most 500 characters.' },
    ],
    [{ noteText: 'Note', expiry: 'last_week' }, { expiry: 'Choose this week or next week.' }],
    [{ noteText: 'Note' }, { expiry: 'Choose this week or next week.' }],
    [
      { noteText: '', expiry: '' },
      { noteText: 'Enter the note.', expiry: 'Choose this week or next week.' },
    ],
  ])('rejects %j', (values, errors) => {
    expect(parseNoteForm(form(values))).toEqual({ ok: false, errors });
  });

  it('does not accept an expiry date from the form', () => {
    const result = parseNoteForm(
      form({ noteText: 'Note', expiry: 'this_week', expiresOn: '2099-01-01' }),
    );
    expect(result).toEqual({
      ok: true,
      data: { noteText: 'Note', expiry: 'this_week' },
    });
  });
});

describe('echoValues', () => {
  it('copies the named fields as text and arrays', () => {
    const data = form({ adults: '2', cookingDays: ['1', '4'], other: 'ignored' });
    expect(echoValues(data, ['adults', 'cookingDays', 'missing'], ['cookingDays'])).toEqual({
      adults: '2',
      cookingDays: ['1', '4'],
    });
  });

  it('skips files', () => {
    const data = new FormData();
    data.set('adults', new Blob(['x']), 'x.txt');
    expect(echoValues(data, ['adults'])).toEqual({});
  });
});

describe('stock mode', () => {
  it.each([
    ['smart', 'smart'],
    ['always', 'always'],
    ['never', 'never'],
    ['', 'smart'],
    [undefined, 'smart'],
  ])('reads %j as %s', (value, expected) => {
    const fields: Record<string, string | string[]> = { ...validHousehold };
    if (value !== undefined) fields.stockMode = value;
    expect(parseHouseholdForm(form(fields))).toMatchObject({
      ok: true,
      data: { stockMode: expected },
    });
  });

  it('refuses another value', () => {
    const result = parseHouseholdForm(form({ ...validHousehold, stockMode: 'sometimes' }));
    expect(result).toMatchObject({ ok: false, errors: { stockMode: expect.any(String) } });
  });
});
