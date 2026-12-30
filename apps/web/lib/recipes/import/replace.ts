// The rules for replacing a saved recipe with a fresh import. Pure.
//
// A recipe is "edited" when a person has worked on it in Beryl since it was
// imported. That is read from stored data:
//   1. an editor save after the first one: `reviewed_at` is later than
//      `created_at` (the first save sets both in one transaction, so a link
//      import saved once in the editor is not edited, and a bulk import,
//      which leaves `reviewed_at` empty, is not edited until someone saves);
//   2. any row in `parse_corrections` for the recipe (a line fixed, confirmed,
//      or reported in To fix);
//   3. any line with `fixed_at` set;
//   4. `edited_at` set: the connector added or changed it, which never marks
//      it reviewed.
// A status change or a cooked log is not an edit.
//
// A replace takes the title, source fields, servings, active time, method, and
// ingredient lines from the import. It keeps the id, notes, status, role,
// unattended time, tags, courses, and privacy switch, and the picture. Notes
// come from the import only when the recipe has none.

import { cleanTags } from '@beryl/core';
import { RECIPE_COURSES } from '../options';
import type { RecipeCourse, RecipeRole, RecipeStatus } from '../types';
import type { RecipeInput } from '../validate';

/** What a replace needs to know about the saved recipe. */
export interface ExistingRecipe {
  id: string;
  title: string;
  sourceName: string | null;
  sourceUrl: string | null;
  imagePath: string | null;
  createdAt: string;
  reviewedAt: string | null;
  /** When the connector last added or changed it. Absent or null: never. */
  editedAt?: string | null;
  notes: string | null;
  status: RecipeStatus;
  role: RecipeRole;
  unattendedMinutes: number | null;
  excludeFromFixtures: boolean;
  tags: readonly string[];
  courses: readonly RecipeCourse[];
  /** True when a correction exists for the recipe, or a line has `fixed_at`. */
  hasLineWork: boolean;
}

/** True when a person has edited the recipe since it was imported. */
export function isEdited(
  recipe: Pick<ExistingRecipe, 'createdAt' | 'reviewedAt' | 'editedAt' | 'hasLineWork'>,
): boolean {
  if (recipe.hasLineWork || (recipe.editedAt ?? null) !== null) return true;
  if (recipe.reviewedAt === null) return false;
  const reviewed = Date.parse(recipe.reviewedAt);
  const created = Date.parse(recipe.createdAt);
  // Fail closed: a time that cannot be read counts as edited.
  if (Number.isNaN(reviewed) || Number.isNaN(created)) return true;
  return reviewed > created;
}

/**
 * Whether a bulk import (Paprika, Instagram) must ask before replacing. A bulk
 * import always saves with `reviewed` off, so any set `reviewed_at` means the
 * editor or a link import made the recipe: it is not a copy of a bulk import,
 * and is asked about. This is stricter than `isEdited`, which a link import
 * uses because its first save is itself an editor save.
 */
export function needsAsk(
  recipe: Pick<ExistingRecipe, 'createdAt' | 'reviewedAt' | 'editedAt' | 'hasLineWork'>,
): boolean {
  return recipe.reviewedAt !== null || isEdited(recipe);
}

/** True when the import should add a picture: it brings one and the recipe has none. */
export function wantsPicture(existing: Pick<ExistingRecipe, 'imagePath'>): boolean {
  return existing.imagePath === null;
}

const blank = (text: string | null): boolean => text === null || text.trim() === '';

/**
 * The values to save over a saved recipe: the import's fields, with what
 * the household added in Beryl kept.
 */
export function mergeForReplace(existing: ExistingRecipe, imported: RecipeInput): RecipeInput {
  const courses = RECIPE_COURSES.filter(
    (course) => existing.courses.includes(course) || imported.courses.includes(course),
  );
  return {
    ...imported,
    notes: blank(existing.notes) ? imported.notes : existing.notes,
    status: existing.status,
    role: existing.role,
    unattendedMinutes: existing.unattendedMinutes ?? imported.unattendedMinutes,
    excludeFromFixtures: existing.excludeFromFixtures || imported.excludeFromFixtures,
    tags: cleanTags([...existing.tags, ...imported.tags]).tags,
    courses,
  };
}
