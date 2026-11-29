import { describe, expect, it } from 'vitest';
import { feedbackToRows, MAX_PER_FEEDBACK } from './feedback';
import { cleanRow } from './rows';
import { raw } from './testing';

const day = '2026-11-20';
const good = (text: string, kind = 'fixed_reading') => {
  const r = raw({
    text,
    kind,
    corrected: { quantity: 4, quantityMax: null, unit: 'tbsp', note: null },
  });
  return {
    kind,
    original_text: text,
    parser_version: '9',
    parsed: JSON.parse(r.parsed as string),
    corrected: JSON.parse(r.corrected as string),
    flag_reasons: ['unmatched-item'],
    created_at: '2026-11-20T10:00:00Z',
  };
};

describe('feedbackToRows', () => {
  it('turns each correction into a row that cleanRow accepts', () => {
    const { rows, malformed } = feedbackToRows([
      {
        corrections: JSON.stringify([
          good('4 tbsp invented sauce'),
          good('1 invented pie', 'line_edited'),
        ]),
        day,
      },
    ]);
    expect(malformed).toBe(0);
    expect(rows).toHaveLength(2);
    const clean = rows.map(cleanRow);
    expect(clean[0]).toMatchObject({
      text: '4 tbsp invented sauce',
      kind: 'fixed_reading',
      createdOn: day,
    });
    expect(clean[1]).toMatchObject({ kind: 'line_edited' });
  });

  it.each([
    ['not JSON', { corrections: '{oops', day }],
    ['not an array', { corrections: '{"a":1}', day }],
    ['a null payload part', { corrections: null, day }],
    ['a bad day', { corrections: '[]', day: 'yesterday' }],
  ])('counts a feedback row that is %s', (_name, row) => {
    expect(feedbackToRows([row])).toEqual({ rows: [], malformed: 1 });
  });

  it('counts an entry that is not an object, and keeps the rest', () => {
    const { rows, malformed } = feedbackToRows([
      { corrections: JSON.stringify(['text', null, good('4 tbsp invented sauce')]), day },
    ]);
    expect(malformed).toBe(2);
    expect(rows).toHaveLength(1);
  });

  it('leaves the checks to cleanRow: a bad kind or an address is dropped there', () => {
    const { rows } = feedbackToRows([
      {
        corrections: JSON.stringify([
          { ...good('4 tbsp invented sauce'), kind: 'bogus' },
          good('see https://example.com for the sauce'),
          { ...good('4 tbsp invented sauce'), parsed: 'not an object' },
        ]),
        day,
      },
    ]);
    expect(rows.map(cleanRow)).toEqual([
      { rejected: 'invalid' },
      { rejected: 'address' },
      { rejected: 'invalid' },
    ]);
  });

  it('takes at most MAX_PER_FEEDBACK corrections from one row', () => {
    const many = Array.from({ length: MAX_PER_FEEDBACK + 5 }, (_, i) =>
      good(`${i + 1} tbsp invented sauce`),
    );
    expect(feedbackToRows([{ corrections: JSON.stringify(many), day }]).rows).toHaveLength(
      MAX_PER_FEEDBACK,
    );
  });
});
