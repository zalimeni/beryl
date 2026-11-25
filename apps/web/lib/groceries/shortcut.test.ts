import { describe, expect, it } from 'vitest';
import { shortcutRunUrl } from './shortcut';

describe('shortcutRunUrl', () => {
  it.each([
    [undefined, 'shortcuts://run-shortcut?name=Beryl%20to%20Groceries'],
    ['Other & name', 'shortcuts://run-shortcut?name=Other%20%26%20name'],
  ])('%s', (name, url) => {
    expect(shortcutRunUrl(name)).toBe(url);
  });
});
