import { describe, expect, it } from 'vitest';
import { feedbackToRows } from './feedback';
import { cleanRow } from './rows';
import { shared } from './testing';

describe('feedbackToRows', () => {
  it('turns each row into one that cleanRow accepts, with the correction own day', () => {
    const { rows, malformed, newestShared } = feedbackToRows([
      shared('4 tbsp invented sauce'),
      shared('1 invented pie', { kind: 'line_edited', corrected: null, shared_on: '2026-11-22' }),
    ]);
    expect(malformed).toBe(0);
    expect(newestShared).toBe('2026-11-22');
    expect(rows.map(cleanRow)).toMatchObject([
      { text: '4 tbsp invented sauce', kind: 'fixed_reading', createdOn: '2026-11-18' },
      { kind: 'line_edited' },
    ]);
  });

  it.each([
    ['null', null],
    ['not a date', 'yesterday'],
    ['a timestamp', '2026-11-20T10:00:00Z'],
  ])('skips and counts a row whose shared day is %s', (_name, shared_on) => {
    expect(feedbackToRows([shared('4 tbsp invented sauce', { shared_on })])).toEqual({
      rows: [],
      malformed: 1,
      newestShared: null,
    });
  });

  it('leaves the other checks to cleanRow', () => {
    const { rows } = feedbackToRows([
      shared('4 tbsp invented sauce', { kind: 'bogus' }),
      shared('see https://example.com for the sauce'),
      shared('4 tbsp invented sauce', { parsed: 'not an object' }),
      shared('4 tbsp invented sauce', { created_on: '2026-11-18T10:15:30' }),
    ]);
    expect(rows.map(cleanRow)).toEqual([
      { rejected: 'invalid' },
      { rejected: 'address' },
      { rejected: 'invalid' },
      { rejected: 'invalid' },
    ]);
  });
});
