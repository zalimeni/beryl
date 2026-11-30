// Shared lines in the house voice. See docs/voice.md.
//
// A line with a term of endearment lives here and nowhere else, so the app can
// keep to at most one on a screen. Labels, errors, and security text never use
// these. The test beside this file checks the whole web app for both rules.

/** The only terms of endearment the app uses. */
export const ENDEARMENTS = ['love', 'dearie'] as const;

export type Endearment = (typeof ENDEARMENTS)[number];

/** Voiced lines that carry an endearment, or that more than one screen shares. */
export const VOICE = {
  /** The `h1` of the not-found page. */
  notFoundTitle: 'Nothing here, love.',
  /** The line under it. */
  notFoundLine: 'This page has wandered off, or the address has a slip in it.',
  /** The no-access page, for a signed-in visitor who is not a member. */
  noAccess: 'Hello, love. You are signed in, but you are not a member of this household yet.',
  /** The headline when a Paprika import finishes. */
  importDone: 'All done, love. Your recipes are on the shelf.',
  /** The home page, for a member who has no recipe access. */
  welcome: 'Come in, love. Meal planning and grocery management for the family.',
  /** An empty list or section: no ingredients, no steps, no preferences. */
  noneWrittenDown: 'None written down yet.',
  /** An empty list of things that would only be shown after they happen. */
  nothingHereYet: 'Nothing here yet.',
  /** An empty list of things to fix. */
  allInOrder: 'All in order.',
  // Lead-ins for a bigger confirmation. Follow one with the plain facts.
  thereWeAre: 'There we are.',
  noted: 'Noted.',
  nearlyThere: 'Nearly there.',
  /** For something that can wait. */
  noRush: 'No rush.',
  /** Only for a stop where nothing is lost. See docs/voice.md. */
  notToWorry: 'Not to worry.',
} as const;

export type VoiceKey = keyof typeof VOICE;

/**
 * Keys of `VOICE` that are empty-state lines. Only these, the intro lines, and
 * the share line may say "I" or "me", or use an exclamation mark.
 */
export const EMPTY_STATE_KEYS = ['noneWrittenDown', 'nothingHereYet', 'allInOrder'] as const;

/**
 * The intro line under the cook picture on each page. The page picks one at
 * random on the server for every visit. Each pool has four lines or more.
 */
export const INTRO_POOLS = {
  plan: [
    'What shall we cook this week?',
    'A good week starts at the stove.',
    'What do you fancy this week?',
    'Something old, something new this week?',
    'A good week starts with a good plan.',
  ],
  recipes: [
    'Everything you cook, in one place.',
    'Old favourites and new ones to try.',
    'The best book I ever read.',
    'Every good dinner, written down.',
    'Tried and true, and a few to try.',
  ],
  import: [
    'Found a good one? Bring it in.',
    'Found something new? Tell us about it!',
    'Spotted a good one? In it goes!',
    'All recipes welcome here.',
  ],
  addRecipe: [
    'A family favourite? Into the book it goes.',
    'Every good recipe deserves a page.',
    'Write it in the book before you cook!',
    'One more for the book.',
  ],
} as const;

export type IntroPage = keyof typeof INTRO_POOLS;

/** For the shared recipe page (#282): one fixed line, never rotated. */
export const SHARE_LINES = ['A good recipe is a secret worth sharing.'] as const;
