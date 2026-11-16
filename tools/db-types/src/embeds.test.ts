// Type-level checks that the generated types work with supabase-js query
// inference, including embeds through views. Nothing here talks to a
// server: the query builders are only typed, never awaited.
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expectTypeOf, it } from 'vitest';
import type { Database } from '../../../apps/web/lib/supabase/database.types';

type Client = SupabaseClient<Database>;
type Data<T> = T extends PromiseLike<{ data: infer D }> ? NonNullable<D> : never;

const recipesWithLines = (db: Client) =>
  db.from('recipes').select('id, lines_to_fix(id, position, canonical_ingredients(name))');
const linesWithIngredient = (db: Client) =>
  db.from('recipe_ingredients').select('id, canonical_ingredients(name)');
const lastSync = (db: Client) => db.rpc('grocery_last_sync');
const queue = (db: Client) => db.from('grocery_queue').insert({ title: 'x' });

describe('generated types with supabase-js', () => {
  it('types recipes -> lines_to_fix -> canonical_ingredients', () => {
    expectTypeOf(recipesWithLines).toBeFunction();
    type Row = Data<ReturnType<typeof recipesWithLines>>[number];
    expectTypeOf<Row['id']>().toEqualTypeOf<string>();
    expectTypeOf<Row['lines_to_fix'][number]['position']>().toEqualTypeOf<number | null>();
    expectTypeOf<Row['lines_to_fix'][number]['canonical_ingredients']>().toEqualTypeOf<{
      name: string;
    } | null>();
  });

  it('types recipe_ingredients -> canonical_ingredients', () => {
    expectTypeOf(linesWithIngredient).toBeFunction();
    type Row = Data<ReturnType<typeof linesWithIngredient>>[number];
    expectTypeOf<Row['canonical_ingredients']>().toEqualTypeOf<{ name: string } | null>();
  });

  it('types function returns and inserts', () => {
    expectTypeOf(lastSync).toBeFunction();
    expectTypeOf<Data<ReturnType<typeof lastSync>>>().toEqualTypeOf<
      { last_pull_at: string; last_push_at: string }[]
    >();
    expectTypeOf(queue).toBeFunction();
  });
});
