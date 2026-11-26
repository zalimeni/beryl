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
