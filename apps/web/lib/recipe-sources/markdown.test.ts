import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from './markdown';

describe('parseInline', () => {
  it.each<[string, string, ReturnType<typeof parseInline>]>([
    ['plain text', 'Hello world', [{ kind: 'text', text: 'Hello world' }]],
    [
      'strong and emphasis',
      'a **b** c *d*',
      [
        { kind: 'text', text: 'a ' },
        { kind: 'strong', text: 'b' },
        { kind: 'text', text: ' c ' },
        { kind: 'em', text: 'd' },
      ],
    ],
    ['an unclosed mark', 'a **b', [{ kind: 'text', text: 'a **b' }]],
    ['an escaped star', '2 \\* 3', [{ kind: 'text', text: '2 * 3' }]],
    ['an escaped backslash', 'a \\\\ b', [{ kind: 'text', text: 'a \\ b' }]],
    ['markup stays text', '<b>x</b>', [{ kind: 'text', text: '<b>x</b>' }]],
    [
      'a script stays text',
      '<script>alert(1)</script>',
      [{ kind: 'text', text: '<script>alert(1)</script>' }],
    ],
    [
      'a link stays text',
      '[a](javascript:alert(1))',
      [{ kind: 'text', text: '[a](javascript:alert(1))' }],
    ],
    ['a trailing backslash', 'end\\', [{ kind: 'text', text: 'end\\' }]],
  ])('%s', (_name, input, expected) => {
    expect(parseInline(input)).toEqual(expected);
  });
});

describe('parseMarkdown', () => {
  it('reads headings, paragraphs, and both kinds of list', () => {
    const blocks = parseMarkdown(
      [
        '# Soup',
        '',
        'Servings: 4',
        '## Ingredients',
        '- salt',
        '- oil',
        '## Steps',
        '1. Chop',
        '2. Fry',
      ].join('\n'),
    );
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'list',
      'heading',
      'list',
    ]);
    expect(blocks[3]).toMatchObject({ ordered: false });
    expect((blocks[3] as { items: unknown[] }).items).toHaveLength(2);
    expect(blocks[5]).toMatchObject({ ordered: true });
  });

  it.each<[string, string]>([
    ['an escaped heading', '\\# Not a heading'],
    ['an escaped bullet', '\\- not a bullet'],
    ['an escaped number', '\\1. not a number'],
  ])('keeps %s as a paragraph', (_name, line) => {
    expect(parseMarkdown(line)[0]?.kind).toBe('paragraph');
  });

  it('shows an escaped marker without its backslash', () => {
    const [block] = parseMarkdown('\\# Not a heading');
    expect(block).toEqual({
      kind: 'paragraph',
      inline: [{ kind: 'text', text: '# Not a heading' }],
    });
  });

  it('keeps raw HTML and addresses as text', () => {
    const [block] = parseMarkdown('<img src=x onerror=alert(1)> https://example.com');
    expect(block).toEqual({
      kind: 'paragraph',
      inline: [{ kind: 'text', text: '<img src=x onerror=alert(1)> https://example.com' }],
    });
  });

  it('starts a new list when the kind changes', () => {
    expect(parseMarkdown('- a\n1. b').map((b) => b.kind)).toEqual(['list', 'list']);
  });

  it('stops at the block limit', () => {
    expect(parseMarkdown('word\n'.repeat(6000))).toHaveLength(5000);
  });

  it('is fast on a long line of marks', () => {
    const started = Date.now();
    parseMarkdown('*a'.repeat(50_000));
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
