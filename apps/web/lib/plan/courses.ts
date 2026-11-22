import 'server-only';
import type { RecipeCourse } from '@beryl/core';
import { createClient } from '../supabase/server';

/** The courses of every recipe, by recipe id. Reads as the signed-in user. */
export async function loadRecipeCourses(): Promise<Map<string, readonly RecipeCourse[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('recipe_list')
    .select('id, courses')
    .overrideTypes<{ id: string; courses: RecipeCourse[] }[], { merge: false }>();
  if (error) throw new Error('load recipe courses', { cause: error });
  return new Map(data.map((row) => [row.id, row.courses]));
}
