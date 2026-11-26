import { describe, expect, it } from 'vitest';
import { checkedSource } from './check';

describe('checkedSource', () => {
  it.each<[string, Parameters<typeof checkedSource>[0], ReturnType<typeof checkedSource>]>([
    [
      'keeps a good source',
      { kind: 'link', url: 'https://example.com/a', content: '# Soup' },
      { kind: 'link', url: 'https://example.com/a', content: '# Soup' },
    ],
    ['drops empty content', { kind: 'link', url: null, content: '  \n ' }, null],
    [
      'drops an address that is not http or https',
      { kind: 'link', url: 'javascript:alert(1)', content: 'x' },
      { kind: 'link', url: null, content: 'x' },
    ],
    [
      'drops an address that is too long',
      { kind: 'link', url: `https://example.com/${'a'.repeat(2000)}`, content: 'x' },
      { kind: 'link', url: null, content: 'x' },
    ],
    [
      'trims the content',
      { kind: 'paprika', url: null, content: '\n  text \n' },
      { kind: 'paprika', url: null, content: 'text' },
    ],
  ])('%s', (_name, input, expected) => {
    expect(checkedSource(input)).toEqual(expected);
  });

  it('cuts content over the limit, marking the cut', () => {
    const source = checkedSource({ kind: 'link', url: null, content: 'word '.repeat(30_000) });
    expect(source?.content.length).toBeLessThanOrEqual(100_000);
    expect(source?.content).toMatch(/\[Cut here: .* 100000 characters\.\]$/);
  });
});
