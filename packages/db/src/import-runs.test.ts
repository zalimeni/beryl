import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the import log and undo (issue #378, part 1): who may read and
// write the log, and the undo rules. Titles and names are neutral inputs.

const INSUFFICIENT_PRIVILEGE = '42501';
const NOT_FOUND = 'P0002';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
};
const run1 = '90000000-0000-4000-8000-000000000001';
const run2 = '90000000-0000-4000-8000-000000000002';
const device = '80000000-0000-4000-8000-000000000001';
const hash = 'a'.repeat(64);

const r = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const ing = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;

const actors = { admin: user(ids.admin), editor: user(ids.editor), outsider: user(ids.outsider) };

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`truncate public.members, public.recipes, public.canonical_ingredients,
    public.import_runs, public.grocery_devices cascade`);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
});

afterAll(async () => {
  await db.close();
});

type Row = Record<string, unknown>;
const q = async (actor: Actor, sql: string, params: unknown[] = []): Promise<Row[]> =>
  (await queryAs<Row>(db, actor, sql, params)).rows;
const code = async (actor: Actor, sql: string, params: unknown[] = []): Promise<string> => {
  try {
    await queryAs(db, actor, sql, params);
    return 'ok';
  } catch (error) {
    return (error as { code: string }).code;
  }
};

const addRecipes = async (...ns: number[]) => {
  for (const n of ns) {
    await db.query(`insert into public.recipes (id, title) values ($1, $2)`, [r(n), `Recipe ${n}`]);
  }
};
const record = (actor: Actor, run: string, created: string[], replaced: string[] = []) =>
  q(actor, `select public.record_import_batch($1, 'paprika', null, $2, $3)`, [
    run,
    created,
    replaced,
  ]);
const undo = async (actor: Actor, run: string, include: string[] = []) =>
  (await q(actor, `select public.undo_import_run($1, $2) as v`, [run, include]))[0]!.v as {
    removed: string[];
    kept: number;
    ingredients_removed: number;
  };
const remaining = async () =>
  (await db.query<{ id: string }>(`select id from public.recipes order by id`)).rows.map(
    (row) => row.id,
  );

describe('access', () => {
  it.each([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ] as const)('%s reads the log: %s run', async (name, count) => {
    await addRecipes(1);
    await record(actors.editor, run1, [r(1)]);
    const rows = await q(actors[name], 'select * from public.import_runs');
    expect(rows).toHaveLength(count);
  });

  it.each(['import_runs', 'import_run_recipes', 'import_run_ingredients'])(
    'anon is denied %s',
    async (table) => {
      expect(await code(anon, `select * from public.${table}`)).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it.each(['import_runs', 'import_run_recipes', 'import_run_ingredients'])(
    'service_role holds no right on %s',
    async (table) => {
      expect(await code(service, `select * from public.${table}`)).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it('refuses an outsider and anon on record and undo', async () => {
    await addRecipes(1);
    expect(
      await code(actors.outsider, `select public.record_import_batch($1,'paprika',null,$2,'{}')`, [
        run1,
        [r(1)],
      ]),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      await code(anon, `select public.record_import_batch($1,'paprika',null,$2,'{}')`, [
        run1,
        [r(1)],
      ]),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(actors.outsider, `select public.undo_import_run($1)`, [run1])).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(await code(anon, `select public.undo_import_run($1)`, [run1])).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it('refuses a direct update of the undo fields and a delete of a run', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    expect(await code(actors.admin, `update public.import_runs set undone_at = now()`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect(await code(actors.admin, `delete from public.import_runs`)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('keeps a run to the member who started it', async () => {
    await addRecipes(1, 2);
    await record(actors.admin, run1, [r(1)]);
    expect(
      await code(actors.editor, `select public.record_import_batch($1,'paprika',null,$2,'{}')`, [
        run1,
        [r(2)],
      ]),
    ).toBe(NOT_FOUND);
  });
});

describe('forged log rows', () => {
  const direct: [string, string][] = [
    ['insert a run', `insert into public.import_runs (id, source) values ('${run2}', 'paprika')`],
    [
      'insert a created row',
      `insert into public.import_run_recipes (run_id, recipe_id, kind, last_run_id)
       values ('${run1}', '${r(1)}', 'created', '${run1}')`,
    ],
    [
      'insert a recorded ingredient',
      `insert into public.import_run_ingredients (run_id, ingredient_id)
       values ('${run1}', '${ing(1)}')`,
    ],
    ['update last_run_id', `update public.import_run_recipes set last_run_id = '${run1}'`],
    ['delete a link', `delete from public.import_run_recipes`],
  ];

  it.each(direct)('refuses an editor to %s directly', async (_label, sql) => {
    await addRecipes(1);
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'x')`, [
      ing(1),
    ]);
    await record(actors.editor, run1, [r(1)]);
    expect(await code(actors.editor, sql)).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(actors.admin, sql)).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('does not log a recipe made before the run as created', async () => {
    await addRecipes(1, 2);
    await db.query(
      `update public.recipes set created_at = now() - interval '1 hour' where id = $1`,
      [r(1)],
    );
    await record(actors.editor, run1, [r(1), r(2)]);
    const logged = await q(actors.admin, `select recipe_id from public.import_run_recipes`);
    expect(logged).toEqual([{ recipe_id: r(2) }]);
    expect((await undo(actors.editor, run1)).removed).toEqual([r(2)]);
    expect(await remaining()).toEqual([r(1)]);
  });

  it('does not take a recipe another run created', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await record(actors.editor, run2, [r(1)]);
    expect(await q(actors.admin, `select run_id from public.import_run_recipes`)).toEqual([
      { run_id: run1 },
    ]);
  });

  it('logs a replaced recipe only when it has a creating row and was just written', async () => {
    await addRecipes(1, 3);
    // Recipe 2 was written an hour ago (the update trigger would reset updated_at).
    await db.query(
      `insert into public.recipes (id, title, updated_at)
       values ($1, 'Recipe 2', now() - interval '1 hour')`,
      [r(2)],
    );
    await record(actors.admin, run1, [r(1), r(2)]);
    await record(actors.editor, run2, [], [r(1), r(2), r(3)]);
    const logged = await q(
      actors.admin,
      `select recipe_id, kind from public.import_run_recipes where run_id = $1`,
      [run2],
    );
    expect(logged).toEqual([{ recipe_id: r(1), kind: 'replaced' }]);
    const moved = await q(
      actors.admin,
      `select recipe_id, last_run_id from public.import_run_recipes where kind = 'created'
       order by recipe_id`,
    );
    expect(moved).toEqual([
      { recipe_id: r(1), last_run_id: run2 },
      { recipe_id: r(2), last_run_id: run1 },
    ]);
  });
});

describe('recording', () => {
  it('logs a run once for many batches and ignores a repeat', async () => {
    await addRecipes(1, 2);
    await record(actors.admin, run1, [r(1)]);
    await record(actors.admin, run1, [r(1), r(2)]);
    expect(await q(actors.admin, 'select * from public.import_runs')).toHaveLength(1);
    expect(await q(actors.admin, 'select * from public.import_run_recipes')).toHaveLength(2);
  });

  it('moves last_run_id on the creating row when a later run replaces', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await record(actors.admin, run2, [], [r(1)]);
    const rows = await q(
      actors.admin,
      `select run_id, kind, last_run_id from public.import_run_recipes order by kind`,
    );
    expect(rows).toEqual([
      { run_id: run1, kind: 'created', last_run_id: run2 },
      { run_id: run2, kind: 'replaced', last_run_id: run2 },
    ]);
  });

  it('keeps one creating run per recipe', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await record(actors.admin, run2, [r(1)]);
    const kinds = await q(
      actors.admin,
      `select run_id from public.import_run_recipes where kind = 'created'`,
    );
    expect(kinds).toEqual([{ run_id: run1 }]);
  });
});

describe('undo rules', () => {
  it('deletes untouched recipes and keeps others', async () => {
    await addRecipes(1, 2);
    await db.query(`insert into public.recipes (id, title) values ($1, 'Old')`, [r(9)]);
    await record(actors.editor, run1, [r(1), r(2)]);
    const result = await undo(actors.editor, run1);
    expect(result.removed.sort()).toEqual([r(1), r(2)]);
    expect(await remaining()).toEqual([r(9)]);
    const [run] = await q(
      actors.admin,
      'select removed_count, kept_count, undone_at from public.import_runs',
    );
    expect(run).toMatchObject({ removed_count: 2, kept_count: 0 });
    expect(run!.undone_at).not.toBeNull();
  });

  it('is not changed by a status, rating, or cooked log', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await db.query(`update public.recipes set status = 'keep', rating = 5`);
    await db.query(`insert into public.cooked_meals (recipe_id) values ($1)`, [r(1)]);
    expect((await undo(actors.admin, run1)).removed).toEqual([r(1)]);
  });

  const edits: [string, string][] = [
    [
      'an editor save after the first',
      `update public.recipes set reviewed_at = created_at + interval '1 minute'`,
    ],
    [
      'a first editor save in the same moment',
      `update public.recipes set reviewed_at = created_at`,
    ],
    [
      'a correction',
      `insert into public.parse_corrections (recipe_id, recipe_ingredient_id, original_text, parser_version, parsed, corrected, kind)
       values ('${r(1)}', (select id from public.recipe_ingredients limit 1), '1 x', 'v', '{}', '{}', 'confirmed_right')`,
    ],
    ['a fixed line', `update public.recipe_ingredients set fixed_at = now()`],
  ];

  it.each(edits)('keeps a recipe after %s (or deletes when not an edit)', async (name, sql) => {
    await addRecipes(1);
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text) values ($1, 0, '1 x')`,
      [r(1)],
    );
    await record(actors.admin, run1, [r(1)]);
    await db.query(sql);
    const result = await undo(actors.admin, run1);
    const edited = name !== 'a first editor save in the same moment';
    expect(result.removed).toEqual(edited ? [] : [r(1)]);
    expect(result.kept).toBe(edited ? 1 : 0);
  });

  it('lists changed recipes in the preview and deletes them only when ticked', async () => {
    await addRecipes(1, 2);
    await record(actors.admin, run1, [r(1), r(2)]);
    await db.query(
      `update public.recipes set reviewed_at = created_at + interval '1 minute' where id = $1`,
      [r(2)],
    );
    const [preview] = await q(actors.admin, `select public.import_run_preview($1) as v`, [run1]);
    expect(preview!.v).toMatchObject({
      delete: 1,
      changed: [{ id: r(2), title: 'Recipe 2', reason: 'edited' }],
    });
    const ticked = await q(actors.admin, `select public.import_run_preview($1, $2) as v`, [
      run1,
      [r(2)],
    ]);
    expect(ticked[0]!.v).toMatchObject({ delete: 2 });
    expect((await undo(actors.admin, run1, [r(2)])).removed.sort()).toEqual([r(1), r(2)]);
  });

  it('ignores a ticked id the run did not create', async () => {
    await addRecipes(1, 2);
    await record(actors.admin, run1, [r(1)]);
    await undo(actors.admin, run1, [r(2)]);
    expect(await remaining()).toEqual([r(2)]);
  });

  it('undoes an older run after a newer one, and keeps what the newer run replaced', async () => {
    await addRecipes(1, 2, 3);
    await record(actors.admin, run1, [r(1), r(2)]);
    await record(actors.admin, run2, [r(3)], [r(2)]);
    const older = await undo(actors.admin, run1);
    expect(older.removed).toEqual([r(1)]);
    expect(older.kept).toBe(1);
    expect(await remaining()).toEqual([r(2), r(3)]);
    const [preview] = await q(actors.admin, `select public.import_run_preview($1) as v`, [run1]);
    expect(preview!.v).toMatchObject({ changed: [{ id: r(2), reason: 'replaced_later' }] });
    const newer = await undo(actors.admin, run2);
    expect(newer.removed).toEqual([r(3)]);
    // The replaced recipe is never restored or deleted by the run that replaced it.
    expect(await remaining()).toEqual([r(2)]);
    expect(
      await q(
        actors.admin,
        "select replaced from (select public.import_run_preview($1) as v) s, lateral (select (s.v->>'replaced')::int as replaced) t",
        [run2],
      ),
    ).toEqual([{ replaced: 1 }]);
  });

  it('counts plan entries and cooked meals, and removes them with the recipe', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await db.query(
      `insert into public.plan_entries (planned_on, recipe_id) values ('2026-11-20', $1)`,
      [r(1)],
    );
    await db.query(`insert into public.cooked_meals (recipe_id) values ($1)`, [r(1)]);
    const [preview] = await q(actors.admin, `select public.import_run_preview($1) as v`, [run1]);
    expect(preview!.v).toMatchObject({ plan_entries: 1, cooked_meals: 1 });
    await undo(actors.admin, run1);
    const left = await db.query<{ n: number }>(
      `select (select count(*) from public.plan_entries) + (select count(*) from public.cooked_meals) as n`,
    );
    expect(Number(left.rows[0]!.n)).toBe(0);
  });

  it('keeps the log rows, with no recipe, after undo', async () => {
    await addRecipes(1);
    await record(actors.admin, run1, [r(1)]);
    await undo(actors.admin, run1);
    expect(await q(actors.admin, 'select recipe_id from public.import_run_recipes')).toEqual([
      { recipe_id: null },
    ]);
  });

  it('answers P0002 for an unknown run', async () => {
    expect(await code(actors.admin, `select public.undo_import_run($1)`, [run1])).toBe(NOT_FOUND);
  });
});

describe('catalog ingredients', () => {
  // ing(1) starter (before the run), ing(2) created in the run and single use,
  // ing(3) created in the run and used by another recipe, ing(4) created in the
  // run with an alias.
  const setup = async () => {
    await db.query(
      `insert into public.canonical_ingredients (id, name, created_at)
      values ($1, 'starter', now() - interval '1 day')`,
      [ing(1)],
    );
    await addRecipes(1, 2);
    await db.query(
      `insert into public.canonical_ingredients (id, name) values ($1,'single'),($2,'shared'),($3,'aliased')`,
      [ing(2), ing(3), ing(4)],
    );
    await db.query(
      `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'a name')`,
      [ing(4)],
    );
    for (const [recipe, ingredient] of [
      [1, 1],
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 3],
    ] as const) {
      await db.query(
        `insert into public.recipe_ingredients (recipe_id, position, original_text, canonical_ingredient_id)
         values ($1, $2, 'x', $3)`,
        [r(recipe), ingredient, ing(ingredient)],
      );
    }
    await record(actors.admin, run1, [r(1)]);
  };
  const names = async () =>
    (
      await db.query<{ name: string }>(
        `select name from public.canonical_ingredients order by name`,
      )
    ).rows.map((row) => row.name);

  it('removes only single-use entries the run created', async () => {
    await setup();
    const [preview] = await q(actors.admin, `select public.import_run_preview($1) as v`, [run1]);
    expect(preview!.v).toMatchObject({ ingredients: 1 });
    const result = await undo(actors.admin, run1);
    expect(result.ingredients_removed).toBe(1);
    expect(await names()).toEqual(['aliased', 'shared', 'starter']);
  });

  it('keeps an entry used by a recipe the undo kept', async () => {
    await setup();
    await db.query(
      `update public.recipes set reviewed_at = created_at + interval '1 minute' where id = $1`,
      [r(1)],
    );
    const result = await undo(actors.admin, run1);
    expect(result.removed).toEqual([]);
    expect(await names()).toHaveLength(4);
  });
});

describe('ingredient window', () => {
  it('records an entry only when it is no older than the recipe that uses it', async () => {
    await addRecipes(1, 2);
    await db.query(
      `update public.recipes set created_at = now() - interval '5 minutes' where id = $1`,
      [r(1)],
    );
    // Older than recipe 2, newer than recipe 1: a run-wide window would take it.
    await db.query(
      `insert into public.canonical_ingredients (id, name, created_at)
       values ($1, 'older than its recipe', now() - interval '2 minutes')`,
      [ing(1)],
    );
    await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'new')`, [
      ing(2),
    ]);
    for (const [recipe, ingredient] of [
      [2, 1],
      [2, 2],
    ] as const) {
      await db.query(
        `insert into public.recipe_ingredients (recipe_id, position, original_text, canonical_ingredient_id)
         values ($1, $2, 'x', $3)`,
        [r(recipe), ingredient, ing(ingredient)],
      );
    }
    await record(actors.admin, run1, [r(1), r(2)]);
    expect(
      await q(actors.admin, `select ingredient_id from public.import_run_ingredients`),
    ).toEqual([{ ingredient_id: ing(2) }]);
  });
});

describe('recipes_record_import', () => {
  const insertDevice = () =>
    db.query(
      `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
       values ($1, 'Phone', $2, $3, 'recipes')`,
      [device, hash, ids.editor],
    );

  it('logs a new shared recipe as a run of the issuer, once', async () => {
    await insertDevice();
    await db.query(
      `insert into public.recipes (id, title, source_url) values ($1, 'Shared', 'https://example.com/a/b')`,
      [r(1)],
    );
    for (let i = 0; i < 2; i += 1) {
      await queryAs(db, service, `select public.recipes_record_import($1, $2)`, [hash, r(1)]);
    }
    const rows = await q(actors.admin, `select source, label, created_by from public.import_runs`);
    expect(rows).toEqual([{ source: 'shared', label: 'example.com', created_by: ids.editor }]);
    expect(await q(actors.admin, 'select 1 from public.import_run_recipes')).toHaveLength(1);
  });

  it('does not log an old recipe', async () => {
    await insertDevice();
    await db.query(
      `insert into public.recipes (id, title, created_at) values ($1, 'Old', now() - interval '1 day')`,
      [r(1)],
    );
    await queryAs(db, service, `select public.recipes_record_import($1, $2)`, [hash, r(1)]);
    expect(await q(actors.admin, 'select 1 from public.import_runs')).toHaveLength(0);
  });

  it('refuses an unknown device, and anon, authenticated', async () => {
    expect(
      await code(service, `select public.recipes_record_import($1, $2)`, ['b'.repeat(64), r(1)]),
    ).toBe('28000');
    expect(
      await code(actors.admin, `select public.recipes_record_import($1, $2)`, [hash, r(1)]),
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await code(anon, `select public.recipes_record_import($1, $2)`, [hash, r(1)])).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});
