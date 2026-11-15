// Hand-written Paprika recipes for tests. Every recipe here is invented. Each
// object has the shape of the parsed JSON of one `.paprikarecipe` entry. The
// base64 text in `photo_data` is made-up filler, not an image.

const FILLER = 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='.repeat(8);

/** A complete recipe, with the fields Paprika writes and the ones this import ignores. */
export const full = {
  uid: 'FIXTURE-0001',
  hash: '0000000000000000000000000000000000000000',
  created: '2024-01-15 09:30:00',
  name: 'Lemon Barley Soup',
  description: 'A bright soup for cold evenings.',
  ingredients:
    '1 cup pearl barley\n2 carrots, diced\n1 onion, chopped\n6 cups vegetable stock\n1 lemon, juiced',
  directions:
    'Rinse the barley.\nSoften the onion and carrots.\nAdd the barley and stock. Simmer for 40 minutes.\nStir in the lemon juice.',
  notes: 'Keeps well for three days.',
  servings: '6 servings',
  prep_time: '15 min',
  cook_time: '45 minutes',
  total_time: '1 hr',
  source: 'Example Kitchen',
  source_url: 'https://recipes.example/lemon-barley-soup',
  rating: 4,
  difficulty: 'Easy',
  categories: ['Soup', 'Weeknight'],
  nutritional_info: 'Calories: 210',
  photo: 'AAAA-1111.jpg',
  photo_hash: 'ffff',
  photo_large: null,
  photo_data: FILLER,
  image_url: 'https://recipes.example/images/soup.jpg',
  on_favorites: false,
  scale: null,
  deleted: false,
};

/** Only a title and ingredients. */
export const minimal = {
  name: 'Toast',
  ingredients: '2 slices bread\n1 tbsp butter',
};

/** Only a title. Everything else is missing. */
export const titleOnly = { name: 'Mystery Dish' };

/** Empty strings where a value is missing, as Paprika writes them. */
export const emptyStrings = {
  name: 'Plain Rice',
  ingredients: '1 cup rice\n2 cups water',
  directions: '',
  notes: '',
  description: '',
  servings: '',
  prep_time: '',
  cook_time: '',
  total_time: '',
  source: '',
  source_url: '',
  rating: 0,
};

/** Times written the way people type them. */
export const oddTimes = {
  name: 'Slow Beans',
  ingredients: '2 cups dried beans',
  directions: 'Soak.\nSimmer.',
  servings: 'Serves 8',
  prep_time: '1 hr 20 mins',
  cook_time: '2 and a half hours',
  total_time: 'overnight',
};

/** Prep and cook times in ISO form and as plain numbers. */
export const isoAndNumbers = {
  name: 'Quick Eggs',
  ingredients: '3 eggs',
  directions: 'Cook.',
  servings: '2',
  prep_time: 'PT5M',
  cook_time: '10',
};

/** Only a total time. */
export const totalOnly = {
  name: 'Overnight Oats',
  ingredients: '1 cup oats\n1 cup milk',
  directions: 'Stir.\nChill.',
  servings: 1,
  total_time: '1 hour',
};

/** Times that cannot be read. */
export const nonsenseTimes = {
  name: 'Time Trouble',
  ingredients: '1 egg',
  directions: 'Boil.',
  servings: '1',
  prep_time: 'a while',
  cook_time: 'until done',
  total_time: '-5',
};

/** Markup and character references in fields. */
export const withHtml = {
  name: '<b>Salt &amp; Pepper</b> Noodles',
  description: '<p>Quick &amp; easy.</p>',
  ingredients: '<ul><li>200 g noodles</li><li>1 tsp salt &amp; pepper</li></ul>',
  directions: '<p>Boil the noodles.</p><p>Toss with <i>salt</i>.<br>Serve.</p>',
  notes: 'Try with <a href="https://recipes.example/extra">extras</a>.<script>alert(1)</script>',
  servings: '2',
  source: '<span>Example   Kitchen</span>',
  source_url: ' https://recipes.example/noodles#comments ',
  prep_time: '5 min',
};

/** Ingredient section headers. */
export const withSections = {
  name: 'Layered Bake',
  ingredients:
    'For the sauce:\n1 cup stock\n1 tbsp flour\n\nTopping:\n2 tbsp parsley\n\nIngredients:\n1 pinch salt',
  directions: 'Make the sauce.\nBake.',
  servings: '4',
  prep_time: '10 min',
  cook_time: '30 min',
};

/** Steps that are numbered, and a step that only starts with a number. */
export const numberedSteps = {
  name: 'Numbered Stew',
  ingredients: '2 cups water',
  directions:
    '1. Heat the water.\nStep 2: Add the rest.\n3) Simmer.\n350 degrees is too hot for this.',
  servings: '3',
  total_time: '30 min',
};

/** A rating of 5, and one out of range. */
export const topRating = { name: 'Best Pancakes', ingredients: '1 cup flour', rating: 5 };
export const wildRating = { name: 'Odd Rating', ingredients: '1 cup flour', rating: 9 };

/** Source addresses that are not safe to keep. */
export const scriptAddress = {
  name: 'Script Address',
  ingredients: '1 egg',
  source_url: 'javascript:alert(1)',
};
export const relativeAddress = {
  name: 'Relative Address',
  ingredients: '1 egg',
  source_url: '/recipes/soup',
};
export const addressWithPassword = {
  name: 'Password Address',
  ingredients: '1 egg',
  source_url: 'https://cook:secret@recipes.example/soup#top',
};

/** Fields with the wrong types. */
export const wrongTypes = {
  name: 'Wrong Types',
  ingredients: ['1 cup flour', '2 eggs'],
  directions: { text: 'Mix.' },
  notes: 42,
  description: true,
  servings: { value: 4 },
  prep_time: ['5 min'],
  cook_time: null,
  total_time: false,
  source: 12,
  source_url: ['https://recipes.example'],
  rating: '4 stars',
};

/** The title is not text. */
export const numericTitle = { name: 12345, ingredients: '1 cup flour' };

/** Control, zero-width, and direction-changing characters. */
export const invisibleCharacters = {
  name: 'Ca\u0000ke‮​ Batter\u0007',
  ingredients: '1 cup​ flour\n‮2 eggs\u0000',
  directions: 'Mix‍ well.⁦\nBake.﻿',
  servings: '4​',
  prep_time: '1​0 min',
  source: 'Example‮ Kitchen',
};

/** Keys that could change an object's prototype. Built from JSON, as a file would be. */
export const prototypeKeys: unknown = JSON.parse(`{
  "__proto__": { "name": "Polluted", "ingredients": "1 poison", "polluted": true },
  "constructor": { "prototype": { "polluted": true } },
  "name": "Prototype Soup",
  "ingredients": "1 cup water",
  "toString": "not a function"
}`);

/** Prototype keys with no real title: only the inherited-looking key has a name. */
export const prototypeTitleOnly: unknown = JSON.parse('{"__proto__": {"name": "Polluted"}}');

/** Values that are not recipe objects. */
export const notObjects: readonly unknown[] = [null, undefined, 'text', 12, true, [], ['a']];

/** Every recipe object above, by name, for tests that check them all. */
export const ALL_RECIPE_FIXTURES: Readonly<Record<string, unknown>> = {
  full,
  minimal,
  titleOnly,
  emptyStrings,
  oddTimes,
  isoAndNumbers,
  totalOnly,
  nonsenseTimes,
  withHtml,
  withSections,
  numberedSteps,
  topRating,
  wildRating,
  scriptAddress,
  relativeAddress,
  addressWithPassword,
  wrongTypes,
  numericTitle,
  invisibleCharacters,
  prototypeKeys,
  prototypeTitleOnly,
};
