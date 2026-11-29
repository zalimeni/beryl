import { describe, expect, it } from 'vitest';
import { fitPayload, payloadText, type ImportPayload, type PayloadLine } from './payload';

const line = (n: number): PayloadLine => ({
  position: n,
  section: null,
  original_text: `${n} cup flour`,
  quantity: n,
  quantity_max: null,
  unit: 'cup',
  item: 'flour',
  note: null,
  ingredient: 'flour',
  needs_review: false,
  flag_only_unmatched: false,
  fixed_at: null,
});

const base = (content: string, lines: PayloadLine[] = [line(1)]): ImportPayload => ({
  version: 1,
  kind: 'import_problem',
  parser_version: '8',
  recipe: { id: 'r', title: 'Pie' },
  source: { kind: 'link', url: null, captured_at: '2026-11-29T00:00:00Z', content },
  lines,
  corrections: [],
  failures: [],
  truncated: false,
});

describe('fitPayload', () => {
  it('leaves a small payload alone', () => {
    const payload = base('short');
    expect(fitPayload(payload)).toBe(payload);
  });

  it.each([
    ['a long source', base('x'.repeat(100_000)), 10_000],
    [
      'many lines',
      base(
        'x',
        Array.from({ length: 2000 }, (_, i) => line(i)),
      ),
      10_000,
    ],
  ])('cuts %s to fit and says so', (_name, payload, max) => {
    const fitted = fitPayload(payload, max);
    expect(JSON.stringify(fitted).length).toBeLessThanOrEqual(max);
    expect(fitted.truncated).toBe(true);
    expect(payload.truncated).toBe(false);
  });
});

describe('payloadText', () => {
  it('prints markup as it is, as text', () => {
    expect(payloadText({ a: '<script>x</script>' })).toContain('<script>x</script>');
  });
});
