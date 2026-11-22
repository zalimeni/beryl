import { describe, expect, it } from 'vitest';
import {
  applyCourseRule,
  COURSE_SYNONYMS,
  courseForTag,
  isRecipeCourse,
  RECIPE_COURSES,
  sortCourses,
  type RecipeCourse,
} from './courses';

describe('COURSE_SYNONYMS', () => {
  it('lists every course name for its own course', () => {
    for (const course of RECIPE_COURSES) expect(COURSE_SYNONYMS[course]).toContain(course);
  });

  it('is lowercase with single spaces, and no word stands for two courses', () => {
    const seen = new Map<string, RecipeCourse>();
    for (const course of RECIPE_COURSES) {
      for (const word of COURSE_SYNONYMS[course]) {
        expect(word).toBe(word.toLowerCase().replace(/\s+/g, ' ').trim());
        expect(seen.get(word), word).toBeUndefined();
        seen.set(word, course);
      }
    }
  });

  it('includes every word the owner named (21 Nov decision)', () => {
    const named: Record<RecipeCourse, string[]> = {
      main: ['main', 'mains', 'main course', 'main dish', 'dinner', 'dinners', 'supper', 'entree'],
      side: ['side', 'sides', 'side dish'],
      dessert: ['dessert', 'desserts', 'pudding', 'puddings', 'sweet'],
      breakfast: ['breakfast', 'brunch'],
      baking: ['baking', 'bread', 'breads', 'cake', 'cakes', 'biscuits', 'cookies'],
      snack: ['snack', 'snacks'],
      drink: ['drink', 'drinks', 'beverage', 'cocktail'],
      component: [
        'component',
        'basic',
        'basics',
        'sauce',
        'sauces',
        'stock',
        'dressing',
        'condiment',
      ],
    };
    for (const course of RECIPE_COURSES) {
      for (const word of named[course]) expect(COURSE_SYNONYMS[course]).toContain(word);
    }
  });
});

describe('courseForTag', () => {
  it.each<[string, RecipeCourse | null]>([
    ['main', 'main'],
    ['Dinner', 'main'],
    ['  SUPPER ', 'main'],
    ['Main  Dish', 'main'],
    ['entree', 'main'],
    ['side dish', 'side'],
    ['Pudding', 'dessert'],
    ['brunch', 'breakfast'],
    ['Cookies', 'baking'],
    ['bread', 'baking'],
    ['snacks', 'snack'],
    ['cocktail', 'drink'],
    ['Sauce', 'component'],
    ['stock', 'component'],
    ['italian', null],
    ['weeknight', null],
    ['soup', null],
    ['', null],
    ['dinner party', null],
    ['starter', null],
  ])('%j gives %j', (tag, expected) => {
    expect(courseForTag(tag)).toBe(expected);
  });
});

describe('applyCourseRule', () => {
  it.each<[string, string[], RecipeCourse[], RecipeCourse[], string[]]>([
    ['no tags', [], [], [], []],
    ['dinner and a cuisine', ['Dinner', 'italian'], [], ['main'], ['italian']],
    ['plain tags stay', ['soup', 'weeknight'], [], [], ['soup', 'weeknight']],
    ['two courses in standard order', ['pudding', 'dinner'], [], ['main', 'dessert'], []],
    ['a repeat course is merged', ['dinner', 'Supper', 'mains'], [], ['main'], []],
    ['keeps given courses', ['cake'], ['main'], ['main', 'baking'], []],
    ['given course is not repeated', ['dinner'], ['main'], ['main'], []],
    ['keeps tag order', ['b', 'dessert', 'a'], [], ['dessert'], ['b', 'a']],
  ])('%s', (_name, tags, courses, wantCourses, wantTags) => {
    expect(applyCourseRule(tags, courses)).toEqual({ courses: wantCourses, tags: wantTags });
  });

  it('does not change its input', () => {
    const tags = ['dinner', 'x'];
    applyCourseRule(tags);
    expect(tags).toEqual(['dinner', 'x']);
  });
});

describe('sortCourses and isRecipeCourse', () => {
  it('orders, dedupes, and drops other values', () => {
    expect(sortCourses(['drink', 'main', 'drink', 'starter', 3, null])).toEqual(['main', 'drink']);
  });

  it.each([
    ['main', true],
    ['component', true],
    ['starter', false],
    ['Main', false],
    [null, false],
  ])('isRecipeCourse(%j) is %j', (value, expected) => {
    expect(isRecipeCourse(value)).toBe(expected);
  });
});
