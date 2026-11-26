import type { PGlite } from '@electric-sql/pglite';
import { VISIBLE_RECIPES_OR } from '@beryl/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

// Recipes with no ingredients or no method (#401).

const adminId = '00000000-0000-4000-8000-00000000000a';
const recipeId = '10000000-0000-4000-8000-000000000001';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, adminId);
}, 60_000);

beforeEach(async () => {
  await db.exec('truncate public.members, public.recipes, public.attention_items cascade');
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [adminId]);
});

afterAll(async () => {
  await db.close();
});

const admin = () => user(adminId);

async function addRecipe(lines: string[], steps: (string | null)[], flagged = false) {
  await db.query(`insert into public.recipes (id, title, steps) values ($1, 'R', $2)`, [
    recipeId,
    steps,
  ]);
  for (const [position, text] of lines.entries()) {
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text, needs_review)
       values ($1, $2, $3, $4)`,
      [recipeId, position, text, flagged],
    );
  }
}

interface ListRow {
  missing_ingredients: boolean;
  missing_steps: boolean;
  needs_review: boolean;
  unmatched_only: boolean;
}

const listSql = `select missing_ingredients, missing_steps, needs_review, unmatched_only
                 from public.recipe_list`;

describe('recipe_list missing parts', () => {
  it.each([
    ['both present', ['1 egg'], ['Beat.'], false, false, false],
    ['no lines', [], ['Beat.'], true, false, true],
    ['no steps', ['1 egg'], [], false, true, true],
    ['only blank steps', ['1 egg'], ['', '   '], false, true, true],
    ['a null step', ['1 egg'], [null], false, true, true],
    ['neither', [], [], true, true, true],
    ['neither, blank steps', [], [' '], true, true, true],
  ])('%s', async (_label, lines, steps, missingIngredients, missingSteps, needsReview) => {
    await addRecipe(lines, steps);
    const { rows } = await queryAs<ListRow>(db, admin(), listSql);
    expect(rows).toEqual([
      {
        missing_ingredients: missingIngredients,
        missing_steps: missingSteps,
        needs_review: needsReview,
        unmatched_only: false,
      },
    ]);
  });

  it('keeps the flagged-line marker for a complete recipe', async () => {
    await addRecipe(['1 egg'], ['Beat.'], true);
    const { rows } = await queryAs<ListRow>(db, admin(), listSql);
    expect(rows[0]).toMatchObject({ needs_review: true, missing_ingredients: false });
  });

  it.each([
    ['both present', ['1 egg'], ['Beat.'], true],
    ['no lines', [], ['Beat.'], true],
    ['no steps', ['1 egg'], [], true],
    ['neither', [], [], false],
    ['neither, blank steps', [], [' '], false],
  ])('the hiding rule for %s', async (_label, lines, steps, shown) => {
    await addRecipe(lines, steps);
    // VISIBLE_RECIPES_OR is a PostgREST list of column.eq.value terms.
    const where = VISIBLE_RECIPES_OR.split(',')
      .map((term) => {
        const [column, , value] = term.split('.');
        return `${column} = ${value}`;
      })
      .join(' or ');
    const { rows } = await queryAs(db, admin(), `select id from public.recipe_list where ${where}`);
    expect(rows).toHaveLength(shown ? 1 : 0);
  });
});

describe('attention_summary missing parts', () => {
  const summarySql = `select recipes_missing_parts, recipes_needing_check, recipes_with_flagged_lines
                      from public.attention_summary`;

  it.each([
    ['complete', ['1 egg'], ['Beat.'], false, 0, 0],
    ['no lines', [], ['Beat.'], false, 1, 1],
    ['no steps', ['1 egg'], [], false, 1, 1],
    ['neither', [], [], false, 1, 1],
    ['flagged only', ['1 egg'], ['Beat.'], true, 0, 1],
    ['flagged and no steps', ['1 egg'], [], true, 1, 1],
  ])('%s', async (_label, lines, steps, flagged, missing, needing) => {
    await addRecipe(lines, steps, flagged);
    const { rows } = await queryAs(db, admin(), summarySql);
    expect(rows).toEqual([
      {
        recipes_missing_parts: missing,
        recipes_needing_check: needing,
        recipes_with_flagged_lines: flagged ? 1 : 0,
      },
    ]);
  });

  it('drops when a missing part is filled in', async () => {
    await addRecipe([], []);
    await db.exec(`update public.recipes set steps = array['Beat.']`);
    await db.query(
      `insert into public.recipe_ingredients (recipe_id, position, original_text)
       values ($1, 0, '1 egg')`,
      [recipeId],
    );
    const { rows } = await queryAs(db, admin(), summarySql);
    expect(rows).toMatchObject([{ recipes_missing_parts: 0, recipes_needing_check: 0 }]);
  });
});

describe('grants and security_invoker', () => {
  it.each(['recipe_list', 'attention_summary'])('%s is security_invoker', async (view) => {
    const { rows } = await db.query<{ v: string[] }>(
      `select reloptions as v from pg_class where oid = $1::regclass`,
      [`public.${view}`],
    );
    expect(rows[0]!.v).toContain('security_invoker=true');
  });

  it.each(['recipe_list', 'attention_summary'])(
    '%s is selectable by authenticated only',
    async (view) => {
      const { rows } = await db.query<{ grantee: string; privilege_type: string }>(
        `select grantee, privilege_type from information_schema.role_table_grants
         where table_schema = 'public' and table_name = $1
           and grantee in ('anon', 'authenticated', 'service_role', 'PUBLIC')
         order by grantee, privilege_type`,
        [view],
      );
      expect(rows).toEqual([{ grantee: 'authenticated', privilege_type: 'SELECT' }]);
    },
  );

  it.each(['recipe_list', 'attention_summary'])(
    '%s is denied to anon and service_role',
    async (view) => {
      for (const actor of [anon, service]) {
        await expect(queryAs(db, actor, `select * from public.${view}`)).rejects.toMatchObject({
          code: '42501',
        });
      }
    },
  );
});
