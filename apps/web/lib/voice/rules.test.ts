import { describe, expect, it } from 'vitest';
import {
  endearmentsIn,
  firstPersonIn,
  introProblems,
  plainProblems,
  thirdPersonProblems,
  voiceProblems,
} from './rules';

describe('voiceProblems', () => {
  it.each([
    'Nothing here, love.',
    'There we are. Household settings saved.',
    'No recipes in the book yet.',
    'What happens next is up to you.',
    'Cauliflower, chopped.',
    'The recipe "Pie" did not import.',
    'Keep this recipe’s lines out of shared test data',
  ])('accepts %j', (text) => {
    expect(voiceProblems(text)).toEqual([]);
  });

  it.each([
    ['Happen the page has wandered off.', 'banned word "happen"'],
    ['Nowt here.', 'banned word "nowt"'],
    ['Ta, pet.', 'banned word "pet"'],
    ['Ey up, what is this?', 'banned phrase "ey up"'],
    ['Oops, that failed.', 'banned word "oops"'],
    ["There is nothin' here.", 'phonetic spelling'],
    ["'appen it moved.", 'phonetic spelling'],
    ["Put it in t' oven.", 'phonetic spelling'],
  ])('flags %j', (text, problem) => {
    expect(voiceProblems(text)).toContain(problem);
  });
});

describe('plainProblems', () => {
  it.each([
    ['Nothing here, love.', 'endearment "love"'],
    ['Try again, dearie.', 'endearment "dearie"'],
    ['Saved!', 'exclamation mark'],
    ['There we are. Saved.', 'lead-in "There we are."'],
    ['Nearly there.', 'lead-in "Nearly there."'],
    ['Not to worry. Try again.', 'lead-in "Not to worry."'],
  ])('flags %j', (text, problem) => {
    expect(plainProblems(text)).toContain(problem);
  });

  it.each([
    ['Not to worry. That stopped part way. Run it again.', 'error', []],
    ['Not to worry. That stopped part way.', 'label', ['lead-in "Not to worry."']],
    ['There we are. Saved.', 'error', ['lead-in "There we are."']],
  ] as const)('checks %j as a %s', (text, kind, expected) => {
    expect(plainProblems(text, kind)).toEqual(expected);
  });

  it.each([
    'Enter a valid email address.',
    'Delete this recipe',
    'Gloves off: not a match.',
    'Noted lines are kept',
  ])('accepts %j', (text) => {
    expect(plainProblems(text)).toEqual([]);
  });
});

describe('endearmentsIn', () => {
  it.each([
    ['Hello, love. Come in, dearie.', ['love', 'dearie']],
    ['Lovely and lovingly', []],
    ['No endearment here.', []],
  ])('finds the endearments in %j', (text, expected) => {
    expect(endearmentsIn(text)).toEqual(expected);
  });
});

describe('thirdPersonProblems', () => {
  it.each(['Nothing here, love.', 'The recipe is saved.', 'A mile or a minute.', 'Meet them.'])(
    'accepts %j',
    (text) => {
      expect(thirdPersonProblems(text)).toEqual([]);
    },
  );

  it.each([
    ['I always say so.', 'first person "I"'],
    ['Tell me about it.', 'first person "me"'],
    ['Saved!', 'exclamation mark'],
  ])('flags %j', (text, problem) => {
    expect(thirdPersonProblems(text)).toContain(problem);
  });
});

describe('firstPersonIn', () => {
  it.each([
    ['I will fetch it, and tell me.', ['I', 'me']],
    ['Item list, in a minute.', []],
    ['Come with me', ['me']],
  ])('finds the words in %j', (text, words) => {
    expect(firstPersonIn(text)).toEqual(words);
  });
});

describe('introProblems', () => {
  it.each(['Tell us about it!', 'The best book I ever read.', 'What shall we cook this week?'])(
    'accepts %j',
    (text) => {
      expect(introProblems(text)).toEqual([]);
    },
  );

  it.each([
    ['In it goes! Come on! Now!', 'more than one exclamation mark'],
    ["I'll tell you.", 'contraction or apostrophe'],
    ['Nowt to do.', 'banned word "nowt"'],
    ['Tell me, pet.', 'banned word "pet"'],
  ])('flags %j', (text, problem) => {
    expect(introProblems(text)).toContain(problem);
  });
});
