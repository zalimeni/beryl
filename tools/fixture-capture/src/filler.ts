// Neutral filler text. It keeps the shape of a string (length class, case
// pattern, punctuation, line breaks, tag and entity shapes) and nothing else.

const SYLLABLES = ['vo', 'ka', 'mi', 'ru', 'ze', 'qu', 'lo', 'ta'];

/** A made-up word of the same length. It never depends on the input word. */
function fillerWord(length: number, offset: number): string {
  let word = '';
  for (let at = 0; word.length < length; at += 1) {
    word += SYLLABLES[(offset + at) % SYLLABLES.length] ?? 'vo';
  }
  return word.slice(0, length);
}

function matchCase(source: string, filler: string): string {
  const letters = [...source];
  if (letters.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase()) {
    return filler.toUpperCase();
  }
  const first = letters[0] ?? '';
  if (first !== first.toLowerCase()) return filler.charAt(0).toUpperCase() + filler.slice(1);
  return filler;
}

const TAG_OR_ENTITY = /(<\/?[A-Za-z][^<>]*>|<!--[\s\S]*?-->|&#?\w{1,12};)/;

/** Named entities whose shape is worth keeping. Any other `&word;` is treated as text. */
const KNOWN_ENTITIES = new Set(
  (
    'amp lt gt quot apos nbsp frac12 frac13 frac14 frac23 frac34 frac18 frac38 frac58 frac78 ' +
    'deg rsquo lsquo rdquo ldquo ndash mdash hellip eacute egrave agrave ccedil ntilde ' +
    'ouml uuml auml times reg copy trade middot bull'
  ).split(' '),
);

const isKnownEntity = (entity: string): boolean =>
  /^&#(?:\d{1,7}|x[0-9a-f]{1,6});$/i.test(entity) || KNOWN_ENTITIES.has(entity.slice(1, -1));
const WORDS = /[\p{L}\p{M}]+|\d/gu;

/** Replace the words and digits of plain text. Everything else stays. */
function fillText(text: string, counter: { n: number }): string {
  return text
    .replace(WORDS, (token) => {
      counter.n += 1;
      if (/^\d$/.test(token)) return '0';
      const length = [...token].length;
      return matchCase(token, fillerWord(length, counter.n));
    })
    .replace(/</g, '&lt;');
}

const SAFE_TAG = /^[a-z][a-z0-9]{0,9}$/;
const BLOCKED_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed']);

/** Keep a tag's name and its attribute names. Replace attribute values. */
function fillTag(tag: string): string {
  const match = /^<(\/?)([A-Za-z][A-Za-z0-9]*)([^<>]*?)(\/?)>$/.exec(tag);
  if (!match) return '';
  const lower = (match[2] ?? '').toLowerCase();
  const name = SAFE_TAG.test(lower) && !BLOCKED_TAGS.has(lower) ? lower : 'span';
  if (match[1] === '/') return `</${name}>`;
  const attributes = [
    ...(match[3] ?? '').matchAll(
      /([A-Za-z][A-Za-z0-9:_-]{0,20})(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g,
    ),
  ].map((m) => (m[2] === undefined ? (m[1] ?? '') : `${m[1]}="x"`));
  const unique = [...new Set(attributes)].slice(0, 4);
  return `<${name}${unique.map((a) => ` ${a}`).join('')}${match[4] ?? ''}>`;
}

/**
 * Neutral filler for one string. Tags and entities keep their shape, comments
 * are dropped, and URLs inside text lose every letter, so no address survives.
 */
export function fillString(text: string): string {
  const counter = { n: 0 };
  return text
    .split(TAG_OR_ENTITY)
    .map((part, index) => {
      if (index % 2 === 0) return fillText(part, counter);
      if (part.startsWith('<!--')) return '';
      if (part.startsWith('&')) return isKnownEntity(part) ? part : fillText(part, counter);
      return fillTag(part);
    })
    .join('');
}
