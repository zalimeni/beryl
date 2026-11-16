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
  /** An empty recipe page section: no ingredients or no steps. */
  noneWrittenDown: 'None written down yet.',
  // Lead-ins for a bigger confirmation. Follow one with the plain facts.
  thereWeAre: 'There we are.',
  noted: 'Noted.',
  nearlyThere: 'Nearly there.',
  /** Only for a stop where nothing is lost. See docs/voice.md. */
  notToWorry: 'Not to worry.',
} as const;

export type VoiceKey = keyof typeof VOICE;
