import { describe, expect, it } from 'vitest';
import {
  isResetConfirmed,
  isResetFormConfirmed,
  RESET_CATALOG_FIELD,
  RESET_FIELD,
  wantsCatalogReset,
} from './reset-input';

describe('isResetConfirmed', () => {
  it.each([
    ['RESET', true],
    ['reset', false],
    ['Reset', false],
    [' RESET', false],
    ['RESET ', false],
    ['RESE', false],
    ['', false],
  ])('%j gives %s', (typed, expected) => {
    expect(isResetConfirmed(typed)).toBe(expected);
  });
});

describe('isResetFormConfirmed', () => {
  const form = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(entries)) data.set(key, value);
    return data;
  };

  it.each([
    ['the word', form({ [RESET_FIELD]: 'RESET' }), true],
    ['another word', form({ [RESET_FIELD]: 'yes' }), false],
    ['no field', form({}), false],
    [
      'a file',
      (() => {
        const d = new FormData();
        d.set(RESET_FIELD, new Blob(['RESET']), 'x');
        return d;
      })(),
      false,
    ],
  ])('%s', (_name, data, expected) => {
    expect(isResetFormConfirmed(data)).toBe(expected);
  });
});

describe('wantsCatalogReset', () => {
  it.each([
    ['ticked', 'on', true],
    ['another value', 'yes', false],
    ['not sent', null, false],
  ])('%s', (_name, value, expected) => {
    const data = new FormData();
    if (value !== null) data.set(RESET_CATALOG_FIELD, value);
    expect(wantsCatalogReset(data)).toBe(expected);
  });
});
