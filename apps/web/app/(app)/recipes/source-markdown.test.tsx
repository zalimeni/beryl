import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SourceMarkdown } from './source-markdown';

const render = (content: string) => renderToStaticMarkup(<SourceMarkdown content={content} />);

describe('SourceMarkdown', () => {
  it('renders headings, paragraphs, lists, and emphasis as elements', () => {
    const markup = render(
      ['# Soup', 'A **thick** and *warm* soup.', '- salt', '- oil', '1. Chop', '2. Fry'].join('\n'),
    );
    expect(markup).toContain('<h3>Soup</h3>');
    expect(markup).toContain('<p>A <strong>thick</strong> and <em>warm</em> soup.</p>');
    expect(markup).toContain('<ul><li>salt</li><li>oil</li></ul>');
    expect(markup).toContain('<ol><li>Chop</li><li>Fry</li></ol>');
  });

  it.each<[string, string]>([
    ['a script', '<script>alert(1)</script>'],
    ['an image with a handler', '<img src=x onerror=alert(1)>'],
    ['a frame', '<iframe src="https://evil.example"></iframe>'],
    ['a style', '<style>body{display:none}</style>'],
  ])('shows %s as text, never as markup', (_name, content) => {
    const markup = render(content);
    expect(markup).not.toMatch(/<(script|img|iframe|style)\b/i);
    expect(markup).toContain('&lt;');
  });

  it.each<[string, string]>([
    ['a Markdown link', '[click](https://evil.example)'],
    ['a javascript link', '[click](javascript:alert(1))'],
    ['an address on its own', 'https://evil.example/path'],
  ])('makes no link or image from %s', (_name, content) => {
    const markup = render(content);
    expect(markup).not.toMatch(/<(a|img)\b/i);
    expect(markup).not.toContain('href=');
  });

  it('shows an escaped heading marker as plain text', () => {
    expect(render('\\# Not a heading')).toBe(
      '<div class="source-text"><p># Not a heading</p></div>',
    );
  });

  it('starts content headings at h3, below the sheet title', () => {
    expect(render('###### Deep')).toContain('<h6>Deep</h6>');
    expect(render('## Mid')).toContain('<h4>Mid</h4>');
  });
});
