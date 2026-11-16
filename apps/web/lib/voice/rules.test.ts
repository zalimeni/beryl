import { describe, expect, it } from 'vitest';
import { endearmentsIn, plainProblems, voiceProblems } from './rules';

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
  ])('flags %j', (text, problem) => {
    expect(plainProblems(text)).toContain(problem);
  });

  it.each(['Enter a valid email address.', 'Delete this recipe', 'Gloves off: not a match.'])(
    'accepts %j',
    (text) => {
      expect(plainProblems(text)).toEqual([]);
    },
  );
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
