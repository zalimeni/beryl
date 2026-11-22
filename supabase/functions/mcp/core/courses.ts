// GENERATED from packages/core/src/recipes/courses.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Recipe courses and the tag rule. Pure.
//
// A course says what a recipe is for. A recipe has any number of them, or
// none. The rule: a tag that matches a course name or a known synonym (case
// ignored) becomes that course and is dropped from the tags. The editor,
// every import, and the one-off data step in the database all use it.
//
// The synonym map below is the one place to review. The migration
// supabase/migrations/20261122020000_recipe_courses.sql holds the same list
// as SQL, and packages/db/src/courses.test.ts fails when the two differ.

/** The courses, in the order they are shown and stored. */
export const RECIPE_COURSES = [
  'main',
  'side',
  'dessert',
  'breakfast',
  'baking',
  'snack',
  'drink',
  'component',
] as const;

export type RecipeCourse = (typeof RECIPE_COURSES)[number];

/**
 * The words that stand for each course, lowercase. Each course name is in
 * its own list. Singular and plural forms are both listed.
 */
export const COURSE_SYNONYMS: Readonly<Record<RecipeCourse, readonly string[]>> = {
  main: [
    'main',
    'mains',
    'main course',
    'main courses',
    'main dish',
    'main dishes',
    'dinner',
    'dinners',
    'supper',
    'entree',
    'entrees',
  ],
  side: ['side', 'sides', 'side dish', 'side dishes'],
  dessert: ['dessert', 'desserts', 'pudding', 'puddings', 'sweet', 'sweets'],
  breakfast: ['breakfast', 'breakfasts', 'brunch'],
  baking: [
    'baking',
    'bread',
    'breads',
    'cake',
    'cakes',
    'biscuit',
    'biscuits',
    'cookie',
    'cookies',
  ],
  snack: ['snack', 'snacks'],
  drink: ['drink', 'drinks', 'beverage', 'beverages', 'cocktail', 'cocktails'],
  component: [
    'component',
    'components',
    'basic',
    'basics',
    'sauce',
    'sauces',
    'stock',
    'stocks',
    'dressing',
    'dressings',
    'condiment',
    'condiments',
    'spice mix',
    'spice mixes',
    'marinade',
    'marinades',
  ],
};

const COURSE_BY_WORD: ReadonlyMap<string, RecipeCourse> = new Map(
  RECIPE_COURSES.flatMap((course) =>
    COURSE_SYNONYMS[course].map((word): [string, RecipeCourse] => [word, course]),
  ),
);

/** True when the value is one of the courses. */
export function isRecipeCourse(value: unknown): value is RecipeCourse {
  return typeof value === 'string' && (RECIPE_COURSES as readonly string[]).includes(value);
}

/** The course a tag stands for, or null. Case and extra spaces are ignored. */
export function courseForTag(tag: string): RecipeCourse | null {
  return COURSE_BY_WORD.get(tag.replace(/\s+/g, ' ').trim().toLowerCase()) ?? null;
}

/**
 * Put courses in the standard order, with no repeats. A value that is not a
 * course is left out.
 */
export function sortCourses(courses: readonly unknown[]): RecipeCourse[] {
  return RECIPE_COURSES.filter((course) => courses.includes(course));
}

export interface CourseSplit {
  /** The given courses plus those the tags stood for, in standard order. */
  courses: RecipeCourse[];
  /** The tags that stand for no course, in their order, repeats kept as given. */
  tags: string[];
}

/**
 * Apply the tag rule. A tag that matches a course name or synonym adds that
 * course and is dropped. The other tags are kept as they are. `courses` is
 * what the recipe already has.
 */
export function applyCourseRule(
  tags: readonly string[],
  courses: readonly RecipeCourse[] = [],
): CourseSplit {
  const found: RecipeCourse[] = [...courses];
  const kept: string[] = [];
  for (const tag of tags) {
    const course = courseForTag(tag);
    if (course === null) kept.push(tag);
    else found.push(course);
  }
  return { courses: sortCourses(found), tags: kept };
}
