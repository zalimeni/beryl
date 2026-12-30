import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCatalogIndex } from '@beryl/core';

vi.mock('server-only', () => ({}));

const { rematchBatch } = await import('./rematch-lines');

const ONION = '11111111-1111-4111-8111-111111111111';
const index = buildCatalogIndex([{ id: ONION, name: 'onion', aliases: [] }]);

type Call = [method: string, ...args: unknown[]];
let log: { table: string; calls: Call[] }[] = [];
let answers: Record<string, ((calls: Call[]) => unknown)[]> = {};

/** A query builder that records calls and answers when awaited. */
function fakeClient() {
  return {
    from(table: string) {
      const calls: Call[] = [];
      log.push({ table, calls });
      const proxy: unknown = new Proxy(
        {},
        {
          get(_, method: string) {
            if (method === 'then') {
              const answer = answers[table]?.shift();
              const value = answer ? answer(calls) : { data: [], error: null };
              return (resolve: (v: unknown) => void) => resolve(value);
            }
            return (...args: unknown[]) => {
              calls.push([method, ...args]);
              return proxy;
            };
          },
        },
      );
      return proxy;
    },
  } as never;
}

function stored(n: number, text = '1 onion') {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  return {
    id,
    recipe_id: '22222222-2222-4222-8222-222222222222',
    original_text: text,
    item: null,
    flag_only_unmatched: false,
    needs_review: true,
  };
}

const ok = (data: unknown, extra = {}) => ({ data, error: null, ...extra });

beforeEach(() => {
  log = [];
  answers = {};
});

describe('rematchBatch', () => {
  it('matches a line saved before the catalog had the ingredient', async () => {
    answers.recipe_ingredients = [
      () => ok([stored(1)]),
      () => ok([]), // the sections of the recipe
      () => ok([{ id: stored(1).id }]),
    ];
    answers.parse_corrections = [() => ok([])];
    const result = await rematchBatch(fakeClient(), index, null, 100);
    expect(result).toEqual({ read: 1, matched: 1, remaining: 0, next: null });
    const write = log.filter((q) => q.table === 'recipe_ingredients')[2];
    expect(write?.calls[0]).toEqual([
      'update',
      {
        item: 'onion',
        canonical_ingredient_id: ONION,
        flag_only_unmatched: false,
        needs_review: false,
      },
    ]);
    // The guards keep a line a person just fixed untouched.
    expect(write?.calls).toContainEqual(['is', 'fixed_at', null]);
    expect(write?.calls).toContainEqual(['is', 'canonical_ingredient_id', null]);
  });

  it('keeps the flag on a line that was reported wrong', async () => {
    answers.recipe_ingredients = [() => ok([stored(1)]), () => ok([]), () => ok([{ id: 'x' }])];
    answers.parse_corrections = [
      () =>
        ok([
          {
            recipe_id: stored(1).recipe_id,
            recipe_ingredient_id: stored(1).id,
            original_text: '1 onion',
          },
        ]),
    ];
    await rematchBatch(fakeClient(), index, null, 100);
    const write = log.filter((q) => q.table === 'recipe_ingredients')[2];
    expect(write?.calls[0]?.[1]).toMatchObject({ needs_review: true });
  });

  it('does not count a write that matched no row', async () => {
    answers.recipe_ingredients = [() => ok([stored(1)]), () => ok([]), () => ok([])];
    answers.parse_corrections = [() => ok([])];
    const result = await rematchBatch(fakeClient(), index, null, 100);
    expect(result.matched).toBe(0);
  });

  it('stops at the batch size, reports what is left, and gives the cursor', async () => {
    const batch = [stored(1), stored(2)];
    answers.recipe_ingredients = [
      () => ok(batch),
      () => ok([]),
      () => ok([{ id: 'a' }]),
      () => ok([{ id: 'b' }]),
      () => ({ data: null, error: null, count: 7 }),
    ];
    answers.parse_corrections = [() => ok([])];
    const result = await rematchBatch(fakeClient(), index, null, 2);
    expect(result).toEqual({ read: 2, matched: 2, remaining: 7, next: stored(2).id });
    const read = log[0]?.calls;
    expect(read).toContainEqual(['limit', 2]);
    expect(read).toContainEqual(['order', 'id']);
  });

  it('clears the flag on a component line, using the sections of its recipe', async () => {
    const line = { ...stored(1, 'all of the sauce'), needs_review: true };
    answers.recipe_ingredients = [
      () => ok([line]),
      () => ok([{ recipe_id: line.recipe_id, section: 'sauce' }]),
      () => ok([{ id: line.id }]),
    ];
    answers.parse_corrections = [() => ok([])];
    await rematchBatch(fakeClient(), index, null, 100);
    const write = log.filter((q) => q.table === 'recipe_ingredients')[2];
    expect(write?.calls[0]?.[1]).toMatchObject({
      canonical_ingredient_id: null,
      needs_review: false,
      flag_only_unmatched: false,
    });
  });

  it('continues after the cursor', async () => {
    answers.recipe_ingredients = [() => ok([])];
    const result = await rematchBatch(fakeClient(), index, stored(5).id, 100);
    expect(result).toEqual({ read: 0, matched: 0, remaining: 0, next: null });
    expect(log[0]?.calls).toContainEqual(['gt', 'id', stored(5).id]);
  });

  it('throws when the read fails, so the caller can report it', async () => {
    answers.recipe_ingredients = [() => ({ data: null, error: { code: '42501', message: 'x' } })];
    await expect(rematchBatch(fakeClient(), index, null, 100)).rejects.toThrow(
      'load unmatched lines',
    );
  });
});

describe('rematchBatch and text lines', () => {
  it('reads only lines that are ingredients, so "Not an ingredient" lines stay text', async () => {
    answers['recipe_ingredients'] = [() => ok([])];
    await rematchBatch(fakeClient(), index, null);
    const read = log.find((entry) => entry.table === 'recipe_ingredients');
    expect(read?.calls).toContainEqual(['eq', 'kind', 'ingredient']);
  });
});
