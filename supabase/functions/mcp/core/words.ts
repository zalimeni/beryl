// GENERATED from packages/core/src/ingredients/words.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * Word lists for the parser. They are plain data. To teach the parser a new
 * word, add it to a list here. Words are lowercase.
 */

/** Words that say "about this much". They go to the note. */
export const APPROX_WORDS: ReadonlySet<string> = new Set([
  'about',
  'approximately',
  'approx',
  'roughly',
  'scant',
  'heaping',
  'heaped',
  'generous',
  'around',
  '~',
]);

/** Size words. By decision they go to the note, not the item. */
export const SIZE_WORDS: ReadonlySet<string> = new Set([
  'small',
  'medium',
  'large',
  'jumbo',
  'big',
  'extra-large',
  'small-sized',
  'medium-sized',
  'large-sized',
  'good-sized',
  'thumb-sized',
  'sized',
  // Short forms seen on older recipe cards: "1 lg onion", "2 med carrots".
  'lg',
  'lge',
  'med',
  'sm',
]);

/**
 * Words that sit between an amount and a unit and describe the measure:
 * "2 thick slices bacon", "1 level tablespoon sugar". The parser reads one
 * as a note only when a unit follows it.
 */
export const UNIT_MODIFIERS: ReadonlySet<string> = new Set([
  'thick',
  'thin',
  'level',
  'rounded',
  'good',
  'full',
  'long',
]);

/** Adverbs that sit in front of a preparation word ("finely chopped"). */
export const ADVERBS: ReadonlySet<string> = new Set([
  'finely',
  'freshly',
  'coarsely',
  'thinly',
  'thickly',
  'roughly',
  'lightly',
  'loosely',
  'firmly',
  'well',
  'very',
  'evenly',
]);

/** Words that follow a preparation word: "chopped finely", "sliced thin". */
export const AFTER_ADVERBS: ReadonlySet<string> = new Set([
  'finely',
  'fine',
  'thinly',
  'thin',
  'coarsely',
  'roughly',
  'small',
  'well',
  'dry',
]);

/**
 * Preparation words and descriptors that go to the note when they lead the
 * item ("2 cups chopped onion") or end it ("2 cloves garlic minced").
 * Words that describe the product itself ("fresh", "frozen", "ground") are
 * not here. They stay in the item.
 */
export const PREPARATION_WORDS: ReadonlySet<string> = new Set([
  'chopped',
  'minced',
  'diced',
  'sliced',
  'grated',
  'shredded',
  'crushed',
  'melted',
  'softened',
  'drained',
  'rinsed',
  'peeled',
  'cubed',
  'crumbled',
  'beaten',
  'whisked',
  'divided',
  'thawed',
  'defrosted',
  'toasted',
  'trimmed',
  'halved',
  'quartered',
  'mashed',
  'smashed',
  'pressed',
  'torn',
  'packed',
  'sifted',
  'chilled',
  'cooked',
  'cooled',
  'warmed',
  'lukewarm',
  'ripe',
  'juiced',
  'squeezed',
  'zested',
  'seeded',
  'pitted',
  'cored',
  'stemmed',
  'deveined',
  'blanched',
  'julienned',
  'shelled',
  'husked',
  'shucked',
  'hulled',
  'washed',
  'scrubbed',
  'boneless',
  'skinless',
  'bone-in',
  'skin-on',
  'deseeded',
  'warm',
  'good-quality',
  'high-quality',
  // Cooking steps that a recipe line names before the item: "4 poached eggs".
  'steamed',
  'boiled',
  'poached',
  'sauteed',
  'sautéed',
  'shaved',
  'snipped',
  'soaked',
  'strained',
  'bruised',
  'charred',
  'spiralized',
  'segmented',
  'patted',
  'slivered',
]);

/**
 * A preparation word that names how an oil was made, so it stays in the
 * item when the item ends in "oil": "toasted sesame oil" is a product, and
 * a cook does not toast oil. Before anything else it is a note: "toasted
 * pecans" are pecans. Other preparation words before an oil stay notes:
 * "melted coconut oil".
 */
export const OIL_PROCESS_WORDS: ReadonlySet<string> = new Set(['toasted']);

/**
 * "hot" before an item is a note ("hot water") unless the next word makes it
 * part of a product name ("hot sauce", "hot dogs", "hot paprika").
 */
export const HOT_PRODUCT_WORDS: ReadonlySet<string> = new Set([
  'sauce',
  'sauces',
  'dog',
  'dogs',
  'honey',
  'paprika',
  'mustard',
  'pepper',
  'peppers',
  'chili',
  'chilli',
  'chile',
  'chiles',
  'chilies',
  'chillies',
  'italian',
  'curry',
  'cocoa',
]);

/**
 * Form words. A form word names the shape a product is sold in: "diced
 * tomatoes", "minced garlic". When the line has a container (can, jar) or a
 * package size, the form word stays in the item, so canned diced tomatoes
 * and fresh tomatoes stay separate. Otherwise it is a preparation note.
 * Every form word is also a preparation word.
 */
export const FORM_WORDS: ReadonlySet<string> = new Set([
  'chopped',
  'diced',
  'crushed',
  'sliced',
  'shredded',
  'minced',
  'peeled',
  'mashed',
  'grated',
  'pureed',
  'puréed',
]);

/**
 * A lone word before "or" that describes the product and so is shared with
 * the second option: "red or yukon potatoes" is "red potatoes" or "yukon
 * potatoes". A first option that is not here is taken as written ("honey or
 * maple syrup" is "honey"), and the flag rule asks a person to check it when
 * the second option is two words.
 */
export const SHARED_HEAD_MODIFIERS: ReadonlySet<string> = new Set([
  'red',
  'green',
  'yellow',
  'white',
  'black',
  'brown',
  'orange',
  'purple',
  'fresh',
  'frozen',
  'dried',
  'dry',
  'canned',
  'raw',
  'cooked',
  'ground',
  'smoked',
  'whole',
  'skim',
  'low-fat',
  'nonfat',
  'full-fat',
  'salted',
  'unsalted',
  'sweet',
  'sweetened',
  'unsweetened',
  'hot',
  'mild',
  'spicy',
  'light',
  'dark',
  'regular',
  'plain',
  'bittersweet',
  'semisweet',
  'chicken',
  'beef',
  'pork',
  'lamb',
  'turkey',
  'vegetable',
]);

/**
 * Adjectives that can stand before a second adjective with a comma between
 * them, right after the amount: "1/2 cup dry, unoaked white wine", "1 cup
 * dry, fruity red wine". Such a comma does not end the item. Nouns such as
 * "chicken" are not here, because "1 lb chicken, cut into strips" ends the
 * item at the comma.
 */
export const COORDINATE_ADJECTIVES: ReadonlySet<string> = new Set([
  'red',
  'green',
  'yellow',
  'white',
  'black',
  'brown',
  'orange',
  'purple',
  'golden',
  'dry',
  'sweet',
  'mild',
  'spicy',
  'light',
  'dark',
  'plain',
  'fresh',
  'crisp',
  'crispy',
  'fruity',
  'firm',
  'soft',
  'waxy',
  'floury',
  'starchy',
  'lean',
  'raw',
  'young',
  'mature',
  'aged',
  'sharp',
]);

/** Words that start a note after a comma, so the comma ends the item: "2 cups white, divided". */
export const NOTE_STARTERS: ReadonlySet<string> = new Set([
  'or',
  'and',
  'plus',
  'for',
  'to',
  'such',
  'see',
  'cut',
  'divided',
  'optional',
  'at',
  'if',
  'as',
  'like',
  'preferably',
  'from',
  'with',
  'each',
  'about',
  'room',
  'use',
  'any',
  'into',
  'in',
  'then',
  'not',
  'no',
  'more',
  'extra',
  'store-bought',
  'homemade',
]);

/**
 * Units that may come after the item: "5 garlic cloves", "3 thyme sprigs".
 * The key is the unit key. The value lists words that show the unit word is
 * part of a product name: "ground cloves" is a spice, and "baby back ribs"
 * and "fish sticks" are products. Other units after the item, such as
 * "bay leaves" or "broccoli florets", stay in the item.
 */
export const UNIT_AFTER_ITEM: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['clove', new Set(['whole', 'ground'])],
  ['sprig', new Set<string>()],
  ['stalk', new Set<string>()],
  ['rib', new Set(['pork', 'beef', 'lamb', 'spare', 'back', 'baby', 'short', 'prime', 'standing'])],
  ['stick', new Set(['fish', 'cheese', 'mozzarella', 'chicken', 'pretzel', 'bread'])],
  ['slice', new Set<string>()],
  ['rasher', new Set<string>()],
  ['head', new Set(['fish'])],
  ['bulb', new Set<string>()],
]);

/**
 * Unit words that are also the name of an ingredient. "Cloves 3-4" and "3
 * cloves" are the spice, so with no other word the unit word is the item.
 */
export const UNIT_WORDS_THAT_ARE_ITEMS: ReadonlySet<string> = new Set(['clove']);

/** Phrases that start with a preparation word but name a product. They stay in the item. */
export const PRODUCT_PHRASES: readonly string[] = ['crushed red pepper'];

/**
 * Words for an amount with no number. They go to the note and the quantity
 * stays empty. A trailing "of" is part of the phrase. Longest phrases first.
 */
export const VAGUE_PHRASES: readonly { words: readonly string[]; note: string }[] = [
  { words: ['a', 'couple', 'of'], note: 'a couple' },
  { words: ['a', 'couple'], note: 'a couple' },
  { words: ['a', 'few'], note: 'a few' },
  { words: ['a', 'little'], note: 'a little' },
  { words: ['a', 'bit', 'of'], note: 'a bit' },
  { words: ['a', 'lot', 'of'], note: 'a lot' },
  { words: ['lots', 'of'], note: 'lots' },
  { words: ['plenty', 'of'], note: 'plenty' },
  { words: ['few'], note: 'few' },
  { words: ['several'], note: 'several' },
  { words: ['some'], note: 'some' },
  { words: ['enough'], note: 'enough' },
  // "More parsley, to serve" and "Additional flour for dusting": an extra amount with no number.
  { words: ['more'], note: 'more' },
  { words: ['additional'], note: 'additional' },
];

/**
 * Words that cannot be part of an item name when the amount comes after it.
 * "Serves 4" and "Bake at 350" are not "item, then amount".
 */
export const NOT_AN_ITEM_WORD: ReadonlySet<string> = new Set([
  'serves',
  'serving',
  'servings',
  'makes',
  'yields',
  'yield',
  'step',
  'steps',
  'no',
  'number',
  'size',
  'grade',
  'option',
  'recipe',
  'for',
  'of',
  'to',
  'with',
  'about',
  'per',
  'in',
  'on',
  'at',
  'by',
  'from',
  'or',
  'plus',
  'x',
  'oven',
  'preheat',
  'bake',
  'cook',
  'time',
  'minutes',
  'hours',
  'degrees',
  'part',
  'day',
  'days',
  'week',
  'weeks',
  'year',
  'years',
]);

/** Phrases where "and" is part of the name, so the item is one ingredient. */
export const AND_IN_NAME: readonly string[] = [
  'half and half',
  'mac and cheese',
  'macaroni and cheese',
  'sweet and sour',
  'sweet and spicy',
  'hot and sour',
  'salt and vinegar',
  'bread and butter',
];

/**
 * Phrases that end a line and belong to the note. Each is the source of a
 * regular expression that must match to the end of the line.
 */
const TRAILING_NOTE_SOURCES: readonly string[] = [
  String.raw`(?:or\s+)?(?:(?:more|extra)\s+)?to\s+(?:taste|serve|garnish|coat|finish|dust|drizzle|season|cover|top|grease|fry|brush)(?:\s+[a-z]+)*`,
  String.raw`(?:or\s+)?as\s+(?:needed|required|desired|necessary)(?:\s+[a-z]+)*`,
  String.raw`(?:or\s+)?if\s+(?:needed|desired|necessary|you\s+like)`,
  String.raw`for\s+[a-z0-9][a-z0-9 ]*`,
  String.raw`optional`,
  String.raw`divided`,
  String.raw`(?:plus|\+)\s+(?:more|extra)(?:\s+[a-z ]+)?`,
  String.raw`(?:at\s+)?room\s+temperature`,
  String.raw`(?:cut|sliced|chopped|torn|broken|diced|cubed)\s+(?:in|into)\s+[a-z0-9 ./-]+`,
];

export const TRAILING_NOTE = new RegExp(`\\s+(${TRAILING_NOTE_SOURCES.join('|')})$`, 'i');

/**
 * Words that the flag rule reads as the start of a leftover note when they
 * stay in the item: "butter softened to room temperature", "bunch of carrot".
 */
export const LEFTOVER_FUNCTION_WORDS: ReadonlySet<string> = new Set([
  'to',
  'for',
  'with',
  'into',
  'until',
  'if',
  'about',
  'plus',
  'per',
  'than',
  'such',
  'as',
  'then',
  'twice',
  'once',
  'overnight',
]);

/** "of" is part of an item name after these words: "cream of tartar", "leg of lamb". */
export const OF_IN_NAME: ReadonlySet<string> = new Set([
  'cream',
  'hearts',
  'heart',
  'leg',
  'shoulder',
  'rack',
  'loin',
  'saddle',
]);

/**
 * Words that end in "ed" and describe a product, so they are not a sign of a
 * leftover preparation word: "canned tomatoes", "smoked paprika", "mixed
 * herbs". The flag rule treats any other word that ends in "ed" and stays in
 * the item as a possible preparation or state word.
 */
export const PRODUCT_PARTICIPLES: ReadonlySet<string> = new Set([
  'aged',
  'baked',
  'bleached',
  'blended',
  'bottled',
  'braised',
  'candied',
  'canned',
  'caramelized',
  'condensed',
  'cracked',
  'creamed',
  'crystallized',
  'cultured',
  'cured',
  'distilled',
  'dried',
  'enriched',
  'evaporated',
  'fermented',
  'filtered',
  'flavored',
  'flavoured',
  'fortified',
  'fried',
  'glazed',
  'granulated',
  'grilled',
  'homogenized',
  'jarred',
  'malted',
  'marinated',
  'mixed',
  'oaked',
  'packaged',
  'pasteurized',
  'pearled',
  'pickled',
  'powdered',
  'prepared',
  'processed',
  'reduced',
  'refined',
  'refried',
  'rolled',
  'roasted',
  'salted',
  'seasoned',
  'skimmed',
  'smoked',
  'spiced',
  'sprouted',
  'stewed',
  'stuffed',
  'sweetened',
  'tinned',
  'unbleached',
  'unfiltered',
  'unoaked',
  'unflavored',
  'unflavoured',
  'unrefined',
  'unsalted',
  'unseasoned',
  'unsweetened',
  'whipped',
]);
