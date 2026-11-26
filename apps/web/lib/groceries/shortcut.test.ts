import { describe, expect, it } from 'vitest';
import { requestOrigin, shortcutCallbackUrl, shortcutRunUrl } from './shortcut';

describe('shortcutRunUrl', () => {
  it.each([
    [undefined, 'shortcuts://run-shortcut?name=Beryl%20to%20Groceries'],
    ['Other & name', 'shortcuts://run-shortcut?name=Other%20%26%20name'],
  ])('%s', (name, url) => {
    expect(shortcutRunUrl(name)).toBe(url);
  });
});

describe('shortcutCallbackUrl', () => {
  const back = 'https%3A%2F%2Fexample.test%2Fgroceries';
  it.each([
    [
      'https://example.test/groceries',
      undefined,
      `shortcuts://x-callback-url/run-shortcut?name=Beryl%20to%20Groceries&x-success=${back}&x-cancel=${back}&x-error=${back}`,
    ],
    [
      'https://example.test/groceries',
      'Other & name',
      `shortcuts://x-callback-url/run-shortcut?name=Other%20%26%20name&x-success=${back}&x-cancel=${back}&x-error=${back}`,
    ],
    [
      'https://example.test/groceries?a=1&b=2',
      undefined,
      'shortcuts://x-callback-url/run-shortcut?name=Beryl%20to%20Groceries' +
        '&x-success=https%3A%2F%2Fexample.test%2Fgroceries%3Fa%3D1%26b%3D2' +
        '&x-cancel=https%3A%2F%2Fexample.test%2Fgroceries%3Fa%3D1%26b%3D2' +
        '&x-error=https%3A%2F%2Fexample.test%2Fgroceries%3Fa%3D1%26b%3D2',
    ],
  ])('%s %s', (returnUrl, name, url) => {
    expect(shortcutCallbackUrl(returnUrl, name)).toBe(url);
  });
});

describe('requestOrigin', () => {
  it.each<[Record<string, string>, string | null]>([
    [{ host: 'app.example.test' }, 'https://app.example.test'],
    [
      { host: 'internal', 'x-forwarded-host': 'app.example.test', 'x-forwarded-proto': 'https' },
      'https://app.example.test',
    ],
    [{ host: 'localhost:3000' }, 'http://localhost:3000'],
    [{ host: 'localhost:3000', 'x-forwarded-proto': 'https' }, 'https://localhost:3000'],
    [{ host: 'a.test', 'x-forwarded-proto': 'ftp' }, 'https://a.test'],
    [
      { 'x-forwarded-host': 'a.test, b.test', 'x-forwarded-proto': 'https, http' },
      'https://a.test',
    ],
    [{ host: 'bad host/evil' }, null],
    [{}, null],
  ])('%j', (headers, origin) => {
    expect(requestOrigin(new Headers(headers))).toBe(origin);
  });
});
