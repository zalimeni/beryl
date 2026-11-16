// What text in the app must not contain. See docs/voice.md. Pure.

import { ENDEARMENTS, VOICE } from './phrases';

/** Dialect words and other endearments the guide rules out. */
export const BANNED_WORDS = [
  'happen',
  'nowt',
  'owt',
  'summat',
  'aye',
  'lass',
  'reet',
  'mither',
  'mardy',
  'bairn',
  'tha',
  'thee',
  'thou',
  'luv',
  'pet',
  'petal',
  'duck',
  'chuck',
  'flower',
  'hun',
  'sweetheart',
  'oops',
] as const;

const BANNED_PHRASES = ['ey up', 'our kid', 'by gum', 'her indoors'] as const;

/** Dropped letters and phonetic spelling, such as "nothin'", "'appen", "o' the", "t' kitchen". */
const PHONETIC = [/\b[a-z]+in'(?![a-z])/i, /(^|[\s("])'[a-z]/i, /\b[ot]'\s/i];

/**
 * The warm lead-ins that open a voiced line. Plain text never opens with one,
 * except that an error where nothing is lost may open with "Not to worry.".
 */
export const LEAD_INS = [
  VOICE.thereWeAre,
  'Right you are.',
  'All done.',
  VOICE.nearlyThere,
  VOICE.noted,
  'No rush.',
  VOICE.notToWorry,
] as const;

const wordPattern = (word: string): RegExp => new RegExp(`\\b${word}\\b`, 'i');

/** The endearments in `text`, in order. */
export function endearmentsIn(text: string): string[] {
  const pattern = new RegExp(`\\b(${ENDEARMENTS.join('|')})\\b`, 'gi');
  return Array.from(text.matchAll(pattern), (match) => (match[1] ?? '').toLowerCase());
}

/** Why `text` breaks the voice limits for any string, or an empty list. */
export function voiceProblems(text: string): string[] {
  const problems: string[] = [];
  for (const word of BANNED_WORDS) {
    if (wordPattern(word).test(text)) problems.push(`banned word "${word}"`);
  }
  const lower = text.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase)) problems.push(`banned phrase "${phrase}"`);
  }
  if (PHONETIC.some((pattern) => pattern.test(text))) problems.push('phonetic spelling');
  return problems;
}

/** What a plain string is: a label, or an error message. */
export type PlainKind = 'label' | 'error';

/**
 * Why `text` is not plain enough for a label or an error, or an empty list.
 * Plain text has no endearment, no exclamation mark, no lead-in, and none of
 * the problems above. Only an error may open with "Not to worry.".
 */
export function plainProblems(text: string, kind: PlainKind = 'label'): string[] {
  const problems = voiceProblems(text);
  for (const word of endearmentsIn(text)) problems.push(`endearment "${word}"`);
  if (text.includes('!')) problems.push('exclamation mark');
  const start = text.trimStart().toLowerCase();
  for (const leadIn of LEAD_INS) {
    if (kind === 'error' && leadIn === VOICE.notToWorry) continue;
    if (start.startsWith(leadIn.toLowerCase())) problems.push(`lead-in "${leadIn}"`);
  }
  return problems;
}
