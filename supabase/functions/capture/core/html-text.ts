// GENERATED from packages/core/src/recipe-import/html-text.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Turn text that may hold HTML into plain text. Pure, and deliberately small:
// this is not an HTML parser. It handles the markup that shows up inside
// recipe fields: a few tags, comments, and character references.

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ensp: '\u2002',
  emsp: '\u2003',
  thinsp: '\u2009',
  shy: '',
  ndash: '\u2013',
  mdash: '\u2014',
  minus: '\u2212',
  hellip: '\u2026',
  lsquo: '\u2018',
  rsquo: '\u2019',
  sbquo: '\u201a',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bdquo: '\u201e',
  laquo: '\u00ab',
  raquo: '\u00bb',
  prime: '\u2032',
  Prime: '\u2033',
  bull: '\u2022',
  middot: '\u00b7',
  deg: '\u00b0',
  times: '\u00d7',
  divide: '\u00f7',
  plusmn: '\u00b1',
  frac12: '\u00bd',
  frac14: '\u00bc',
  frac34: '\u00be',
  frac13: '\u2153',
  frac23: '\u2154',
  frac18: '\u215b',
  frac38: '\u215c',
  frac58: '\u215d',
  frac78: '\u215e',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  euro: '\u20ac',
  pound: '\u00a3',
  cent: '\u00a2',
  agrave: '\u00e0',
  aacute: '\u00e1',
  acirc: '\u00e2',
  auml: '\u00e4',
  ccedil: '\u00e7',
  egrave: '\u00e8',
  eacute: '\u00e9',
  ecirc: '\u00ea',
  euml: '\u00eb',
  iacute: '\u00ed',
  icirc: '\u00ee',
  ntilde: '\u00f1',
  oacute: '\u00f3',
  ocirc: '\u00f4',
  ouml: '\u00f6',
  uacute: '\u00fa',
  ucirc: '\u00fb',
  uuml: '\u00fc',
  szlig: '\u00df',
  Eacute: '\u00c9',
};

// Numeric references 128-159 mean Windows-1252 characters in HTML.
const WINDOWS_1252 =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
  '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';

function fromCodePoint(code: number): string {
  if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
  if (code >= 0x80 && code <= 0x9f) return WINDOWS_1252.charAt(code - 0x80);
  return String.fromCodePoint(code);
}

/**
 * Decode character references: named ones we know (`&amp;`, `&frac12;`),
 * and numeric ones (`&#39;`, `&#x27;`). Unknown names are left as written.
 * It decodes once, so `&amp;lt;` becomes `&lt;`.
 */
export function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/g,
    (match, decimal?: string, hex?: string, name?: string) => {
      if (decimal !== undefined) return fromCodePoint(Number.parseInt(decimal, 10));
      if (hex !== undefined) return fromCodePoint(Number.parseInt(hex, 16));
      // Own keys only, so `&constructor;` is not read off the prototype.
      if (name !== undefined && Object.hasOwn(NAMED_ENTITIES, name)) return NAMED_ENTITIES[name]!;
      return match;
    },
  );
}

// Tags that end a line of text. They become a line break before stripping.
const LINE_BREAK_TAG = /<\s*(?:br|\/?(?:p|div|li|ul|ol|h[1-6]|tr|section|article))\b[^<>]*>/gi;
// A real tag needs a letter or slash after "<", so "<5 minutes" is kept.
// An unclosed comment runs to the end. That keeps matching linear.
const ANY_TAG = /<\/?[a-zA-Z][^<>]*>|<!--[\s\S]*?(?:-->|$)/g;

/**
 * Remove tags until none are left. One pass is not enough: removing the tag
 * in `<<b>script>` leaves a new one behind.
 */
function stripTags(text: string): string {
  let current = text;
  for (let round = 0; round < 20; round += 1) {
    const next = current.replace(LINE_BREAK_TAG, '\n').replace(ANY_TAG, '');
    if (next === current) return next;
    current = next;
  }
  // Still changing after 20 rounds: hostile input. Drop every angle bracket.
  return current.replace(/[<>]/g, ' ');
}

/** Characters that can hide text, reorder it, or confuse a reader or a tool. */
function isUnsafe(code: number): boolean {
  return (
    code <= 0x08 ||
    (code >= 0x0e && code <= 0x1f) || // control characters (tab, line feed, and form feed are kept)
    (code >= 0x7f && code <= 0x9f) || // delete and C1 controls
    (code >= 0xd800 && code <= 0xdfff) || // an unpaired surrogate
    (code >= 0x200b && code <= 0x200f) || // zero-width characters, and left/right marks
    (code >= 0x202a && code <= 0x202e) || // bidirectional embeddings and overrides
    code === 0x2060 || // word joiner
    (code >= 0x2066 && code <= 0x2069) || // bidirectional isolates
    code === 0x061c || // Arabic letter mark
    code === 0xfeff || // byte order mark
    code === 0xfffe ||
    code === 0xffff ||
    (code >= 0xe0000 && code <= 0xe007f) // Unicode tag characters
  );
}

/** Remove unsafe characters, collapse whitespace, and normalise to NFC. */
export function cleanTextLine(line: string): string {
  let kept = '';
  for (const char of line) {
    if (!isUnsafe(char.codePointAt(0) ?? 0)) kept += char;
  }
  return kept.replace(/\s+/g, ' ').trim().normalize('NFC');
}

/**
 * Plain text, split into lines. Line-ending tags such as `<br>`, `</p>`, and
 * `</li>` and real line breaks end a line. Other tags are dropped, character
 * references are decoded once, and markup that decoding reveals is dropped
 * too. Control, zero-width, bidirectional, and tag characters are removed,
 * whitespace is collapsed, the text is normalised to NFC, and empty lines
 * are removed. The result is plain text. It is never HTML.
 */
export function htmlToLines(raw: string): string[] {
  let text = stripTags(raw.replace(/\r\n?/g, '\n'));
  text = decodeEntities(text);
  if (text.includes('<')) text = stripTags(text);
  return text
    .split('\n')
    .map(cleanTextLine)
    .filter((line) => line !== '');
}

/** Plain text on one line. Line breaks become single spaces. */
export function htmlToText(raw: string): string {
  return htmlToLines(raw).join(' ');
}

/** Text from a JSON value. Only strings count: anything else is "". */
export function textOf(value: unknown): string {
  return typeof value === 'string' ? htmlToText(value) : '';
}
