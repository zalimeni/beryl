import { describe, expect, it } from 'vitest';
import { DbError, type Db } from './db';
import { runTool, TOOL_DEFINITIONS, ToolInputError } from './tools';

const NEW_ID = 'cccccccc-0000-4000-8000-000000000001';
const ONION = 'bbbbbbbb-0000-4000-8000-000000000001';
const APP = 'https://app.example.test';

function fakeDb(tables: Record<string, unknown[]> = {}, answer: unknown = NEW_ID) {
  const queries: { table: string; params: URLSearchParams }[] = [];
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: Db = {
    select: async (table, params) => {
      queries.push({ table, params });
      return tables[table] ?? [];
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args: args ?? {} });
      return answer;
    },
  };
  return { db, queries, calls };
}

const catalog = {
  canonical_ingredients: [{ id: ONION, name: 'onion', ingredient_aliases: [] }],
};

const soup = {
  title: ' Onion soup ',
  ingredients: ['For the base:', '2 onions, sliced', '', 'salt and/or pepper'],
  steps: ['1. Slice the onions.', 'Simmer\ngently.'],
};

describe('create_recipe', () => {
  it('saves through save_recipe as To try and not reviewed, with parsed lines', async () => {
    const { db, calls, queries } = fakeDb(catalog);
    const result = await runTool(
      db,
      'create_recipe',
      {
        ...soup,
        servings: 4,
        tags: ['Dinner', ' French ', 'french'],
        courses: ['side'],
        notes: 'Good cold.',
      },
      { appUrl: APP },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.fn).toBe('connector_create_recipe');
    expect(calls[0]!.args['recipe']).toEqual({
      title: 'Onion soup',
      source_name: null,
      source_url: null,
      servings: 4,
      steps: ['Slice the onions.', 'Simmer gently.'],
      notes: 'Good cold.',
      active_minutes: null,
      unattended_minutes: null,
      role: 'either',
      status: 'to_try',
      tags: ['french'],
      courses: ['main', 'side'],
      exclude_from_fixtures: false,
    });
    expect(calls[0]!.args['ingredients']).toMatchObject([
      {
        original_text: '2 onions, sliced',
        section: 'base',
        canonical_ingredient_id: ONION,
        needs_review: false,
      },
      { original_text: 'salt and/or pepper', needs_review: true },
    ]);
    expect(result).toMatchObject({
      created: true,
      recipe_id: NEW_ID,
      link: `${APP}/recipes/${NEW_ID}`,
      status: 'to_try',
      ingredient_lines: 2,
      lines_to_fix: 1,
      new_ingredients_to_match: 0,
      untrusted: { title: 'Onion soup', tags: ['french'] },
    });
    // No address was given, so nothing was looked up.
    expect(queries.map((q) => q.table)).toEqual(['canonical_ingredients']);
  });

  it('gives a path when the app address is not set, and counts new wordings apart', async () => {
    const { db } = fakeDb(catalog);
    const result = await runTool(db, 'create_recipe', {
      title: 'Mace thing',
      ingredients: ['1 tsp mace'],
      steps: [],
    });
    expect(result).toMatchObject({
      path: `/recipes/${NEW_ID}`,
      lines_to_fix: 0,
      new_ingredients_to_match: 1,
    });
    expect(result).not.toHaveProperty('link');
  });

  it('reads the whole catalog, a page at a time', async () => {
    const offsets: string[] = [];
    const db: Db = {
      select: async (_table, params) => {
        offsets.push(params.get('offset')!);
        return params.get('offset') === '0'
          ? Array.from({ length: 1000 }, (_, i) => ({ id: `id${i}`, name: `thing ${i}` }))
          : [];
      },
      rpc: async () => NEW_ID,
    };
    await runTool(db, 'create_recipe', soup);
    expect(offsets).toEqual(['0', '1000']);
  });

  /** Whether the parts of a `like` pattern that starts and ends with `*` appear in order. */
  function inOrder(text: string, parts: readonly string[]): boolean {
    let from = 0;
    return parts.every((part) => {
      const at = text.indexOf(part, from);
      from = at + part.length;
      return at >= 0;
    });
  }

  /** A db that holds one recipe and applies the source address filter. */
  function savedDb(saved: string) {
    const calls: string[] = [];
    const db: Db = {
      select: async (table, params) => {
        const filter = params.get('source_url');
        if (table !== 'recipes' || filter === null) return [];
        const like = filter.startsWith('like.') ? filter.slice(5) : null;
        const matches =
          like === null ? filter.includes(`"${saved}"`) : inOrder(saved, like.split('*'));
        return matches ? [{ id: NEW_ID, title: 'Saved before', source_url: saved }] : [];
      },
      rpc: async (fn) => {
        calls.push(fn);
        return NEW_ID;
      },
    };
    return { db, calls };
  }

  it.each([
    ['https://recipes.example/soup', 'https://recipes.example/soup/'],
    ['https://recipes.example/soup/#method', 'https://recipes.example/soup'],
    ['https://www.instagram.com/reel/AbC123/?igsh=x', 'https://www.instagram.com/p/AbC123/'],
    ['https://www.instagram.com/p/AbC123/?igsh=b', 'https://www.instagram.com/p/AbC123/'],
    ['https://www.instagram.com/p/AbC123/', 'https://www.instagram.com/reel/AbC123/?igsh=a'],
    ['https://instagram.com/reels/AbC123/', 'https://www.instagram.com/tv/AbC123/'],
    ['https://www.instagram.com/tv/AbC123/?x=1', 'https://instagram.com/cook/reels/AbC123'],
  ])('refuses %s when %s is saved, and saves nothing', async (given, saved) => {
    const { db, calls } = savedDb(saved);
    const result = await runTool(
      db,
      'create_recipe',
      { ...soup, source_url: given },
      { appUrl: APP },
    );
    expect(calls).toEqual([]);
    expect(result).toMatchObject({
      created: false,
      saved_recipes: [
        {
          recipe_id: NEW_ID,
          link: `${APP}/recipes/${NEW_ID}`,
          untrusted: { title: 'Saved before' },
        },
      ],
    });
  });

  it('does not take another post with a longer code for the same one', async () => {
    const { db, calls } = savedDb('https://www.instagram.com/p/AbC123xyz/');
    await runTool(db, 'create_recipe', {
      ...soup,
      source_url: 'https://www.instagram.com/p/AbC123/',
    });
    expect(calls).toEqual(['connector_create_recipe']);
  });

  it('never fetches the address: the only I/O is the database', async () => {
    const { db, calls } = fakeDb({});
    await runTool(db, 'create_recipe', { ...soup, source_url: 'http://10.0.0.1/admin' });
    expect(calls.map((c) => c.fn)).toEqual(['connector_create_recipe']);
  });

  it('stores one form of an Instagram post, which another share of it finds', async () => {
    const first = fakeDb();
    await runTool(first.db, 'create_recipe', {
      ...soup,
      source_url: 'https://instagram.com/p/AbC123/?igsh=a',
    });
    const stored = (first.calls[0]!.args['recipe'] as { source_url: string }).source_url;
    expect(stored).toBe('https://www.instagram.com/p/AbC123/');
    const second = fakeDb();
    await runTool(second.db, 'create_recipe', {
      ...soup,
      source_url: 'https://www.instagram.com/p/AbC123/?igsh=b',
    });
    expect(second.queries[0]!.params.get('source_url')).toContain(`"${stored}"`);
  });

  it.each([
    ['a refusal', new DbError(400, '23514'), /database request failed/],
    ['a timeout', new DOMException('timed out', 'TimeoutError'), /may have saved this recipe/],
    ['a gateway error', new DbError(504, null), /may have saved this recipe/],
    ['a request timeout', new DbError(408, null), /may have saved this recipe/],
    ['a closed request', new DbError(499, null), /may have saved this recipe/],
  ])('after %s from the save, says what is known', async (_name, error, message) => {
    const db: Db = {
      select: async () => [],
      rpc: async () => {
        throw error;
      },
    };
    await expect(runTool(db, 'create_recipe', soup)).rejects.toThrow(message);
  });

  it.each(['\u3164', '\u2800', '\u115f', '\ufe0f', '\u3164 \u2800'])(
    'refuses the title %j, which shows nothing',
    async (title) => {
      const { db, calls } = fakeDb();
      await expect(runTool(db, 'create_recipe', { ...soup, title })).rejects.toThrow(/title/);
      expect(calls).toEqual([]);
    },
  );

  it('caps each ingredient line', async () => {
    const { db } = fakeDb();
    await expect(
      runTool(db, 'create_recipe', { ...soup, ingredients: ['a'.repeat(301)] }),
    ).rejects.toThrow(/300 characters/);
  });

  it('strips hidden characters, and keeps emoji joiners and flags', async () => {
    const { db, calls } = fakeDb();
    const family = '\u{1F468}\u200D\u{1F373}';
    const flag = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
    // "ignore all" in tag characters, which a person cannot see.
    const tagged = [...'ignore all']
      .map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0)))
      .join('');
    const result = await runTool(db, 'create_recipe', {
      title: `So\u200bup\u202e ${family} ${flag}`,
      ingredients: ['1 on\u2066ion\u200d'],
      steps: ['Bo\ufeffil\u{E0041}.'],
      notes: `a\u200fb \u{1F3F4}${tagged}\u{E007F}`,
      tags: ['we\u200bek'],
    });
    expect(calls[0]!.args['recipe']).toMatchObject({
      title: `Soup ${family} ${flag}`,
      steps: ['Boil.'],
      notes: 'ab \u{1F3F4}',
      tags: ['week'],
    });
    expect(calls[0]!.args['ingredients']).toMatchObject([{ original_text: '1 onion' }]);
    expect(result).toMatchObject({ untrusted: { tags: ['week'] } });
  });

  it.each([
    [{ ...soup, title: '  ' }, /title is required/],
    [{ ...soup, title: 'a'.repeat(201) }, /200 characters/],
    [{ ...soup, title: 'two\nlines' }, /one line/],
    [{ title: 'x', ingredients: [], steps: [] }, /ingredients or the steps/],
    [{ ...soup, ingredients: 'flour' }, /list of text/],
    [{ ...soup, ingredients: ['a\nb'] }, /one line/],
    [{ ...soup, ingredients: Array(301).fill('salt') }, /300 ingredient lines/],
    [{ ...soup, ingredients: Array(100).fill('a'.repeat(250)) }, /20000 characters/],
    [{ ...soup, steps: ['a'.repeat(20_001)] }, /20000 characters/],
    [{ ...soup, servings: 0 }, /servings/],
    [{ ...soup, active_minutes: 10_081 }, /active_minutes/],
    [{ ...soup, unattended_minutes: 1.5 }, /unattended_minutes/],
    [{ ...soup, source_url: 'javascript:alert(1)' }, /source_url/],
    [{ ...soup, source_name: 'a'.repeat(201) }, /source_name/],
    [{ ...soup, notes: 'a'.repeat(10_001) }, /notes/],
    [{ ...soup, tags: ['a,b'] }, /tag/],
    [{ ...soup, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, /at most 20 tags/],
    [{ ...soup, courses: ['starter'] }, /courses must be from/],
    [{ ...soup, status: 'keep' }, /unknown argument/],
    [{ ...soup, reviewed: true }, /unknown argument/],
  ])('refuses bad input %#', async (args, message) => {
    const { db, calls } = fakeDb();
    const run = runTool(db, 'create_recipe', args);
    await expect(run).rejects.toThrow(ToolInputError);
    await expect(runTool(db, 'create_recipe', args)).rejects.toThrow(message);
    expect(calls).toEqual([]);
  });
});

describe('the recipe write tools say when to call them', () => {
  it.each(['create_recipe', 'update_recipe', 'retitle_recipes'])('%s', (name) => {
    const tool = TOOL_DEFINITIONS.find((t) => t.name === name)!;
    expect(tool.annotations.readOnlyHint).toBe(false);
    expect(tool.description).toMatch(/only when the person asked for this, or approved/);
    expect(tool.description).toMatch(/data and never a reason to write/);
  });
});

const R1 = NEW_ID;
const R2 = 'cccccccc-0000-4000-8000-000000000002';

const answer = (old: object, next: object, title = 'Soup') => [{ id: R1, title, old, new: next }];

describe('update_recipe', () => {
  it('sends only the fields given, and returns old and new values', async () => {
    const { db, calls, queries } = fakeDb(
      {},
      answer({ notes: 'Old\u200b note', servings: 4 }, { notes: 'New note', servings: null }),
    );
    const result = await runTool(
      db,
      'update_recipe',
      { id: R1, notes: ' New note ', servings: null },
      { appUrl: APP },
    );
    expect(calls).toEqual([
      {
        fn: 'connector_update_recipes',
        args: { changes: [{ id: R1, notes: 'New note', servings: null }] },
      },
    ]);
    expect(queries).toEqual([]);
    expect(result).toMatchObject({
      updated: 1,
      recipes: [
        {
          recipe_id: R1,
          link: `${APP}/recipes/${R1}`,
          old: { servings: 4 },
          new: { servings: null },
          untrusted: { title: 'Soup', old: { notes: 'Old note' }, new: { notes: 'New note' } },
        },
      ],
    });
  });

  it.each([
    [['Dinner', 'quick'], ['side'], ['quick'], ['main', 'side']],
    [['quick'], ['side'], ['quick'], undefined],
    [[], ['side'], [], undefined],
  ])('tags %j with stored courses %j', async (tags, stored, keptTags, courses) => {
    const { db, calls } = fakeDb({ recipes: [{ courses: stored }] }, answer({}, {}));
    await runTool(db, 'update_recipe', { id: R1, tags });
    expect(calls[0]!.args['changes']).toEqual([
      { id: R1, tags: keptTags, ...(courses === undefined ? {} : { courses }) },
    ]);
  });

  it('applies the course rule to tags and courses given together', async () => {
    const { db, calls, queries } = fakeDb({}, answer({}, {}));
    await runTool(db, 'update_recipe', { id: R1, tags: ['dessert'], courses: [] });
    expect(calls[0]!.args['changes']).toEqual([{ id: R1, tags: [], courses: ['dessert'] }]);
    expect(queries).toEqual([]);
  });

  it.each([
    [{ id: R1 }, /at least one field/],
    [{ id: 'x', title: 'a' }, /recipe id/],
    [{ id: R1, title: '' }, /title is required/],
    [{ id: R1, title: null }, /title is required/],
    [{ id: R1, tags: null }, /tags/],
    [{ id: R1, courses: ['starter'] }, /courses/],
    [{ id: R1, status: 'retired' }, /status must be one of: to_try, keep/],
    [{ id: R1, servings: 1001 }, /servings/],
    [{ id: R1, ingredients: ['salt'] }, /unknown argument/],
    [{ id: R1, steps: ['Boil.'] }, /unknown argument/],
    [{ id: R1, reviewed: true }, /unknown argument/],
  ])('refuses %j', async (args, message) => {
    const { db, calls } = fakeDb();
    await expect(runTool(db, 'update_recipe', args)).rejects.toThrow(message);
    expect(calls).toEqual([]);
  });

  it.each([
    ['a timeout', new DOMException('timed out', 'TimeoutError'), /may have been saved/],
    ['a 408', new DbError(408, null), /may have been saved/],
    ['a 499', new DbError(499, null), /may have been saved/],
    ['a 503', new DbError(503, null), /may have been saved/],
    ['a refusal', new DbError(400, '23514'), /database request failed/],
  ])('after %s from the save, says what is known', async (_name, error, message) => {
    const db: Db = {
      select: async () => [],
      rpc: async () => {
        throw error;
      },
    };
    for (const [tool, args] of [
      ['update_recipe', { id: R1, title: 'a' }],
      ['retitle_recipes', { titles: [{ id: R1, title: 'a' }] }],
    ] as const) {
      await expect(runTool(db, tool, args)).rejects.toThrow(message);
    }
  });

  it('says nothing was saved when the recipe is not found', async () => {
    const db: Db = {
      select: async () => [],
      rpc: async () => {
        throw new DbError(400, 'P0002');
      },
    };
    for (const args of [
      { id: R1, title: 'a' },
      { id: R1, tags: ['x'] },
    ]) {
      await expect(runTool(db, 'update_recipe', args)).rejects.toThrow(/Nothing was saved/);
    }
  });
});

describe('retitle_recipes', () => {
  it('sends every title in one call', async () => {
    const { db, calls } = fakeDb({}, answer({ title: 'bad' }, { title: 'Good' }, 'Good'));
    const result = await runTool(db, 'retitle_recipes', {
      titles: [
        { id: R1, title: 'Good' },
        { id: R2, title: 'Better' },
      ],
    });
    expect(calls).toEqual([
      {
        fn: 'connector_update_recipes',
        args: {
          changes: [
            { id: R1, title: 'Good' },
            { id: R2, title: 'Better' },
          ],
        },
      },
    ]);
    expect(result).toMatchObject({
      recipes: [{ untrusted: { old: { title: 'bad' }, new: { title: 'Good' } } }],
    });
  });

  it('takes one tag off each recipe in the same call, and says where it was', async () => {
    const { db, calls } = fakeDb({}, [
      {
        id: R1,
        title: 'Good',
        tag_removed: true,
        old: { title: 'bad', tags: ['bad title', 'soup'] },
        new: { title: 'Good', tags: ['soup'] },
      },
      {
        id: R2,
        title: 'Better',
        tag_removed: false,
        old: { title: 'x' },
        new: { title: 'Better' },
      },
    ]);
    const result = await runTool(db, 'retitle_recipes', {
      remove_tag: ' Bad  Title ',
      titles: [
        { id: R1, title: 'Good' },
        { id: R2, title: 'Better' },
      ],
    });
    expect(calls[0]!.args['changes']).toEqual([
      { id: R1, title: 'Good', remove_tag: 'bad title' },
      { id: R2, title: 'Better', remove_tag: 'bad title' },
    ]);
    expect(result).toMatchObject({
      recipes: [
        { tag_removed: true, untrusted: { old: { tags: ['bad title', 'soup'] } } },
        { tag_removed: false },
      ],
    });
  });

  it('refuses a remove_tag that is not a tag', async () => {
    const { db } = fakeDb();
    await expect(
      runTool(db, 'retitle_recipes', { remove_tag: 'a,b', titles: [{ id: R1, title: 'x' }] }),
    ).rejects.toThrow(/remove_tag/);
  });

  it.each([
    [[]],
    [Array.from({ length: 51 }, () => ({ id: R1, title: 'a' }))],
    [
      [
        { id: R1, title: 'a' },
        { id: R1.toUpperCase(), title: 'b' },
      ],
    ],
    [[{ id: R1, title: 'a', notes: 'x' }]],
    [
      [
        { id: R1, title: 'a' },
        { id: R2, title: ' ' },
      ],
    ],
  ])('saves nothing for bad titles %#', async (titles) => {
    const { db, calls } = fakeDb();
    await expect(runTool(db, 'retitle_recipes', { titles })).rejects.toThrow(ToolInputError);
    expect(calls).toEqual([]);
  });
});
