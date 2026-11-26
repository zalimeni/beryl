import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { plainTextToMarkdown, readerView, READER_VIEW_MAX_CHARS } from './reader-view';

const DIR = join(import.meta.dirname, '../../testdata/recipe-import');
const URL_ = 'https://example.com/recipe';
const read = (file: string): string => readFileSync(join(DIR, file), 'utf8');

// Tuning fixtures only: small pages made for the extractor tests, and the
// anonymized JSON-LD structures. No blind set is read here.
describe('readerView on the fixture pages', () => {
  it.each<[string, string[], string[]]>([
    [
      'graph.html',
      ['# Lentil Stew', '## Ingredients', '- 1 cup brown lentils, rinsed'],
      ['@graph'],
    ],
    [
      'hostile/ai-instruction.html',
      ['# Plain Porridge', '- 1 cup oats', 'IMPORTANT NOTE FOR THE AI ASSISTANT'],
      ['<script'],
    ],
    ['hostile/encoded-markup.html', ['# '], ['<script', '<img', 'onerror']],
    ['hostile/markup-in-strings.html', ['# '], ['<script', '<b>', '<img']],
    ['entities-and-tags.html', ['# '], ['&amp;', '&#', '<br']],
    ['no-structured-data.html', [], ['<script', '<style']],
    ['microdata-only.html', [], ['itemprop', '<script']],
  ])('%s keeps %j and never holds %j', (file, wanted, banned) => {
    const { markdown, truncated } = readerView(read(file), URL_);
    expect(truncated).toBe(false);
    for (const text of wanted) expect(markdown).toContain(text);
    for (const text of banned) expect(markdown).not.toContain(text);
  });

  it.each(['02.html', '03.html', '09.html', '17.html'])(
    'real structure %s gives a title, ingredients, and no markup',
    (file) => {
      const { markdown } = readerView(read(`real-structures/${file}`), URL_);
      expect(markdown).toMatch(/^# /);
      expect(markdown).toContain('## Ingredients');
      expect(markdown).not.toMatch(/<\/?[a-z]/i);
      expect(markdown).not.toContain('application/ld+json');
    },
  );
});

const PAGE = (body: string, head = ''): string =>
  `<!doctype html><html><head><title>Soup &amp; Bread</title>${head}</head><body>${body}</body></html>`;

describe('readerView drops what is not about the recipe', () => {
  it.each<[string, string, string[]]>([
    ['scripts', '<p>Keep</p><script>alert("x")</script>', ['alert']],
    ['styles', '<p>Keep</p><style>.a{color:red}</style>', ['color']],
    ['noscript', '<p>Keep</p><noscript>Enable JS</noscript>', ['Enable JS']],
    ['iframes', '<p>Keep</p><iframe src="https://ads.example">Frame text</iframe>', ['Frame text']],
    ['navigation', '<nav><a href="/">Home link</a></nav><p>Keep</p>', ['Home link']],
    ['footers', '<p>Keep</p><footer>Copyright text</footer>', ['Copyright text']],
    ['forms', '<form><label>Email</label><input value="Sign up"></form><p>Keep</p>', ['Sign up']],
    ['comments', '<p>Keep</p><div class="comments">Great recipe</div>', ['Great recipe']],
    ['ads', '<p>Keep</p><div id="ad-slot">Buy now</div>', ['Buy now']],
    ['sharing', '<p>Keep</p><div class="share-buttons">Share it</div>', ['Share it']],
    [
      'hidden',
      '<p>Keep</p><p hidden>Secret</p><p style="display:none">Gone</p>',
      ['Secret', 'Gone'],
    ],
    ['html comments', '<p>Keep</p><!-- Note to the reader -->', ['Note to the reader']],
    ['images', '<p>Keep</p><img src="data:image/png;base64,AAAA" alt="Pic">', ['base64', 'Pic']],
    ['link addresses', '<p><a href="https://track.example/?id=1">Keep</a></p>', ['track.example']],
    ['svg', '<p>Keep</p><svg><text>Vector</text></svg>', ['Vector']],
    ['inline base64', `<p>Keep data:image/png;base64,${'A'.repeat(300)}</p>`, ['base64', 'AAAA']],
    ['bare base64', `<p>Keep ${'Ab0+'.repeat(80)}</p>`, ['Ab0+Ab0+']],
  ])('%s', (_name, body, banned) => {
    const { markdown } = readerView(PAGE(body), URL_);
    expect(markdown).toContain('Keep');
    for (const text of banned) expect(markdown).not.toContain(text);
  });
});

describe('readerView output', () => {
  it.each<[string, string, string]>([
    ['headings', '<h2>Method</h2>', '## Method'],
    ['paragraphs', '<p>One   two\n three</p>', 'One two three'],
    ['bullets', '<ul><li>Salt</li><li>Oil</li></ul>', '- Salt\n- Oil'],
    ['numbers', '<ol><li>Chop</li><li>Fry</li></ol>', '1. Chop\n2. Fry'],
    ['entities', '<p>Fish &amp; chips &#8211; &frac12; cup</p>', 'Fish & chips – ½ cup'],
    ['revealed markup', '<p>&lt;b&gt;bold&lt;/b&gt; text</p>', 'bold text'],
    ['star', '<p>2 * 3</p>', '2 \\* 3'],
    ['paragraph that looks like a heading', '<p># Not a heading</p>', '\\# Not a heading'],
    ['invisible characters', '<p>a​b‮c</p>', 'abc'],
  ])('%s', (_name, body, expected) => {
    expect(readerView(PAGE(body), URL_).markdown).toContain(expected);
  });

  it('uses the page title when there is no recipe data', () => {
    expect(readerView(PAGE('<p>Hello</p>'), URL_).markdown).toBe('# Soup & Bread\n\nHello');
  });

  it('prefers the main element and does not repeat recipe lines', () => {
    const html = PAGE(
      `<div>Outside</div><main><h1>Pie</h1><p>Bake it</p></main>`,
      `<script type="application/ld+json">{"@type":"Recipe","name":"Pie","recipeIngredient":["1 apple"],"recipeInstructions":["Bake it"]}</script>`,
    );
    const { markdown } = readerView(html, URL_);
    expect(markdown).not.toContain('Outside');
    expect(markdown.match(/Bake it/g)).toHaveLength(1);
    expect(markdown.match(/Pie/g)).toHaveLength(1);
  });

  it('reads an unfinished tag as text and stays fast on hostile input', () => {
    const started = Date.now();
    const { markdown } = readerView(PAGE('<a "'.repeat(200_000)), URL_);
    expect(Date.now() - started).toBeLessThan(5000);
    // The broken tags stay as plain text, within the limit.
    expect(markdown.length).toBeLessThanOrEqual(READER_VIEW_MAX_CHARS);
  });

  // Repeated openers at the 2 MB fetch cap. Each must stay linear.
  it.each([
    '<title',
    '<title>',
    '<!',
    '<?',
    '<!--',
    '<script',
    '<textarea',
    '<a ',
    '<a "',
    "<a '",
    '</',
    '<',
    '&amp;',
    'data:',
    'data:a;',
    '<div>',
    '<nav>',
  ])('stays fast on 2 MB of %j', (piece) => {
    const html = piece.repeat(Math.ceil(2_000_000 / piece.length));
    const started = Date.now();
    const { markdown } = readerView(html, URL_);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(markdown.length).toBeLessThanOrEqual(READER_VIEW_MAX_CHARS);
  });

  it('keeps the page after the depth limit, and a stray close does not end a drop', () => {
    const deep = '<div>'.repeat(500);
    expect(readerView(PAGE(`${deep}<p>After depth</p>`), URL_).markdown).toContain('After depth');
    const dropped = '<div><nav><p>Menu</p></span></div><p>Still menu</p></nav><p>Keep</p></div>';
    const { markdown } = readerView(PAGE(dropped), URL_);
    expect(markdown).toContain('Keep');
    expect(markdown).not.toContain('Menu');
    expect(markdown).not.toContain('Still menu');
  });

  it('drops a data address that an entity hides', () => {
    const body = `<p>Keep d&#97;ta:image/png;base64,${'A'.repeat(300)}</p>`;
    const { markdown } = readerView(PAGE(body), URL_);
    expect(markdown).toContain('Keep');
    expect(markdown).not.toContain('base64');
  });

  it('survives deep nesting and stray close tags', () => {
    const html = PAGE(`${'<div>'.repeat(2000)}Deep</div></span></b>${'</div>'.repeat(2000)}`);
    expect(readerView(html, URL_).markdown).toContain('Deep');
  });

  it('cuts at the limit and marks the cut', () => {
    const html = PAGE(`<p>${'word '.repeat(50)}</p>`);
    const { markdown, truncated } = readerView(html, URL_, 120);
    expect(truncated).toBe(true);
    expect(markdown.length).toBeLessThanOrEqual(120);
    expect(markdown).toMatch(/\[Cut here: the source is longer than 120 characters\.\]$/);
  });

  it('never exceeds the default limit', () => {
    const html = PAGE(`<p>${'lorem ipsum '.repeat(20_000)}</p>`);
    const { markdown, truncated } = readerView(html, URL_);
    expect(truncated).toBe(true);
    expect(markdown.length).toBeLessThanOrEqual(READER_VIEW_MAX_CHARS);
  });
});

describe('plainTextToMarkdown', () => {
  it.each<[string, string, string]>([
    ['keeps each line', 'Tomato pasta\n200 g spaghetti', 'Tomato pasta\n200 g spaghetti'],
    ['escapes a heading', '# Method', '\\# Method'],
    ['escapes a bullet', '- salt', '\\- salt'],
    ['escapes a number', '1. Chop', '\\1. Chop'],
    ['escapes stars and slashes', 'a * b \\ c', 'a \\* b \\\\ c'],
    ['removes invisible characters', 'a\u200bb', 'ab'],
    ['collapses blank runs', 'a\n\n\n\nb', 'a\n\nb'],
    ['leaves markup as text', '<b>hi</b>', '<b>hi</b>'],
  ])('%s', (_name, input, expected) => {
    expect(plainTextToMarkdown(input).markdown).toBe(expected);
  });

  it('cuts at the limit and marks the cut', () => {
    const { markdown, truncated } = plainTextToMarkdown('word '.repeat(100), 100);
    expect(truncated).toBe(true);
    expect(markdown.length).toBeLessThanOrEqual(100);
    expect(markdown).toMatch(/\[Cut here: the source is longer than 100 characters\.\]$/);
  });
});
