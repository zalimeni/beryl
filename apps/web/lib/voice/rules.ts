// What text in the app must not contain. See docs/voice.md. Pure.

import { ENDEARMENTS } from './phrases';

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

/**
 * Why `text` is not plain enough for a label or an error, or an empty list.
 * Plain text has no endearment, no exclamation mark, and none of the problems
 * above.
 */
export function plainProblems(text: string): string[] {
  const problems = voiceProblems(text);
  for (const word of endearmentsIn(text)) problems.push(`endearment "${word}"`);
  if (text.includes('!')) problems.push('exclamation mark');
  return problems;
}
