import { describe, expect, it } from 'vitest';
import {
  cleanSummary,
  DETAIL_MAX_CHARS,
  SUMMARY_MAX,
  validateAttentionInput,
  type AttentionInput,
} from './validate';

const RECIPE = '10000000-0000-4000-8000-000000000001';

describe('cleanSummary', () => {
  it.each([
    ['  hello   world \n', 'hello world'],
    ['', ''],
    ['   ', ''],
  ])('cleans %j to %j', (raw, expected) => {
    expect(cleanSummary(raw)).toBe(expected);
  });

  it('keeps a summary of exactly the limit', () => {
    const text = 'a'.repeat(SUMMARY_MAX);
    expect(cleanSummary(text)).toBe(text);
  });

  it('shortens a longer summary to the limit and ends it with an ellipsis', () => {
    const out = cleanSummary('a'.repeat(SUMMARY_MAX + 50));
    expect(out).toHaveLength(SUMMARY_MAX);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('validateAttentionInput', () => {
  const base: AttentionInput = { kind: 'import_failed', summary: 'Import failed' };

  it('accepts a minimal item and fills the defaults', () => {
    expect(validateAttentionInput(base)).toEqual({
      ok: true,
      value: { kind: 'import_failed', summary: 'Import failed', detail: {}, recipe_id: null },
    });
  });

  it('keeps detail and a recipe id', () => {
    const result = validateAttentionInput({
      ...base,
      detail: { link: 'https://example.test/a', batch: 7, nested: { ok: true } },
      recipeId: RECIPE,
    });
    expect(result).toEqual({
      ok: true,
      value: {
        kind: 'import_failed',
        summary: 'Import failed',
        detail: { link: 'https://example.test/a', batch: 7, nested: { ok: true } },
        recipe_id: RECIPE,
      },
    });
  });

  it('drops undefined values from detail', () => {
    const result = validateAttentionInput({ ...base, detail: { a: 1, b: undefined } });
    expect(result).toMatchObject({ ok: true, value: { detail: { a: 1 } } });
  });

  it('shortens a long summary instead of refusing it', () => {
    const result = validateAttentionInput({ ...base, summary: 'x'.repeat(1000) });
    expect(result.ok && result.value.summary).toHaveLength(SUMMARY_MAX);
  });

  it.each([
    ['an unknown kind', { ...base, kind: 'nope' as never }],
    ['a blank summary', { ...base, summary: '  \n ' }],
    ['a summary that is not text', { ...base, summary: 5 as never }],
    ['a recipe id that is not a uuid', { ...base, recipeId: 'abc' }],
    ['a detail array', { ...base, detail: [] as never }],
    ['a detail string', { ...base, detail: 'text' as never }],
    ['a detail class instance', { ...base, detail: new Date() as never }],
    ['a detail over the size limit', { ...base, detail: { big: 'x'.repeat(DETAIL_MAX_CHARS) } }],
    ['a detail that cannot be JSON', { ...base, detail: { n: BigInt(1) } }],
  ])('refuses %s', (_name, input) => {
    expect(validateAttentionInput(input)).toMatchObject({ ok: false });
  });

  it('refuses a detail with a cycle', () => {
    const detail: Record<string, unknown> = {};
    detail.self = detail;
    expect(validateAttentionInput({ ...base, detail })).toMatchObject({ ok: false });
  });

  it('treats null detail and null recipe id as none', () => {
    expect(validateAttentionInput({ ...base, detail: null, recipeId: null })).toMatchObject({
      ok: true,
      value: { detail: {}, recipe_id: null },
    });
  });

  it('never echoes the input in a message', () => {
    const result = validateAttentionInput({ ...base, recipeId: 'secret-token-value' });
    expect(JSON.stringify(result)).not.toContain('secret-token-value');
  });
});
