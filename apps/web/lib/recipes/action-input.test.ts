import { describe, expect, it } from 'vitest';
import { parseActionInput } from './action-input';

const id = '10000000-0000-4000-8000-000000000001';

describe('parseActionInput', () => {
  it('reads a recipe id', () => {
    expect(parseActionInput('recipeId', { id })).toEqual({ ok: true, data: { id } });
    expect(parseActionInput('recipeId', { id: 'nope' })).toEqual({ ok: false });
    expect(parseActionInput('recipeId', {})).toEqual({ ok: false });
  });

  it.each(['to_try', 'keep', 'retired'])('accepts status %s', (status) => {
    expect(parseActionInput('status', { id, status })).toEqual({ ok: true, data: { id, status } });
  });

  it.each(['deleted', '', 'KEEP'])('rejects status %j', (status) => {
    expect(parseActionInput('status', { id, status })).toEqual({ ok: false });
  });

  it.each([
    ['1', 1],
    ['5', 5],
    ['', null],
  ])('reads rating %j as %j', (rating, expected) => {
    expect(parseActionInput('rating', { id, rating })).toEqual({
      ok: true,
      data: { id, rating: expected },
    });
  });

  it.each(['0', '6', '3.5', 'x', '12'])('rejects rating %j', (rating) => {
    expect(parseActionInput('rating', { id, rating })).toEqual({ ok: false });
  });

  it('reads FormData', () => {
    const form = new FormData();
    form.set('id', id);
    form.set('status', 'keep');
    expect(parseActionInput('status', form)).toEqual({ ok: true, data: { id, status: 'keep' } });
  });

  it('rejects a file where text is expected', () => {
    const form = new FormData();
    form.set('id', new Blob([id]), 'id.txt');
    expect(parseActionInput('recipeId', form)).toEqual({ ok: false });
  });
});
