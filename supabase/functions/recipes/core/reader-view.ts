// GENERATED from packages/core/src/recipe-import/reader-view.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// A "reader view" of a fetched page: minimal Markdown that keeps what is about
// the recipe and drops the rest. Pure, and deliberately small: this is not an
// HTML parser. The page is untrusted data. The result is plain text, never
// HTML, and the app shows it as text.
//
// Kept: the title, the recipe's own data (servings, time, ingredients, steps
// from the page's JSON-LD) when there is any, and the main text of the page as
// headings, paragraphs, and lists.
//
// Dropped: scripts, styles, templates, frames, vector and canvas drawings,
// media, forms and their controls, navigation, footers, sidebars, comments,
// advertising, sharing, newsletter and consent blocks, hidden elements,
// images and their `data:` addresses, link addresses, attributes of every
// kind, and long runs of base64 text.
//
// Work is linear in the size of the page: the scanner never looks ahead
// without a bound, and an unfinished tag is read as text.

import { extractRecipeFromHtml } from './extract.ts';
import { cleanTextLine, htmlToText } from './html-text.ts';

/** The most Markdown kept for one source, truncation marker included. */
export const READER_VIEW_MAX_CHARS = 100_000;

/** Pages larger than this are cut before reading. The fetch limit is far below it. */
const MAX_INPUT_CHARS = 3_000_000;
/** The longest tag the scanner reads. A longer one is read as text. */
const MAX_TAG_CHARS = 4096;
/** Deepest element nesting tracked. Deeper elements count as having no children. */
const MAX_DEPTH = 400;
/** Tokens read from one page. */
const MAX_TOKENS = 400_000;

/** Elements dropped with everything inside them. */
const DROP_TAGS = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'frame',
  'frameset',
  'svg',
  'math',
  'canvas',
  'object',
  'embed',
  'applet',
  'video',
  'audio',
  'picture',
  'map',
  'form',
  'button',
  'select',
  'option',
  'textarea',
  'nav',
  'footer',
  'aside',
  'dialog',
  'menu',
]);

/** Elements whose text is never markup. The scanner skips to their closing tag. */
const RAW_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'textarea']);

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

/** Elements that end a block of text. */
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'main',
  'header',
  'blockquote',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'tr',
  'td',
  'th',
  'caption',
  'figure',
  'figcaption',
  'pre',
  'hr',
  'address',
  'details',
  'summary',
  'fieldset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

/** A class or id word that marks a part of the page that is not the recipe. */
const NOISE_WORD =
  /(?:^|[\s_-])(?:ad|ads|adsense|advert|advertisement|advertising|banner|breadcrumb|breadcrumbs|comment|comments|respond|cookie|cookies|consent|gdpr|newsletter|popup|modal|overlay|promo|promoted|related|share|sharing|social|sidebar|subscribe|subscription|sponsor|sponsored|tracking|widget|disqus|nav|navbar|navigation|menu|footer|masthead|toolbar|skip|print|rating|reviews?|jump)(?:$|[\s_-])/i;

/** Roles of page furniture. */
const NOISE_ROLE =
  /^(?:navigation|banner|contentinfo|complementary|search|form|dialog|alert|menu|menubar|toolbar)$/i;

/** Elements that are never dropped for their class or id: they hold the page. */
const WRAPPERS = new Set(['html', 'body', 'main', 'article']);

interface Token {
  kind: 'open' | 'close' | 'text';
  name: string;
  /** For an open tag: true when it drops its content for its attributes. */
  noise: boolean;
  /** Raw text of a text token. */
  text: string;
}

const ATTRIBUTE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** True when the attributes say the element is hidden or is page furniture. */
function isNoise(name: string, attributes: string): boolean {
  if (WRAPPERS.has(name)) return false;
  ATTRIBUTE.lastIndex = 0;
  for (let found = ATTRIBUTE.exec(attributes); found !== null; found = ATTRIBUTE.exec(attributes)) {
    const key = found[1]!.toLowerCase();
    const value = found[2] ?? found[3] ?? found[4] ?? '';
    if (key === 'hidden') return true;
    if (key === 'aria-hidden' && value.toLowerCase() === 'true') return true;
    if (key === 'role' && NOISE_ROLE.test(value.trim())) return true;
    if (key === 'style' && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(value)) return true;
    if ((key === 'class' || key === 'id') && NOISE_WORD.test(value)) return true;
  }
  return false;
}

/** Find the end of the raw text element that starts at `from`. */
function rawTextEnd(html: string, name: string, from: number): number {
  const close = new RegExp(`</${name}\\b`, 'gi');
  close.lastIndex = from;
  const found = close.exec(html);
  return found === null ? html.length : found.index;
}

/** Find the `>` that ends the tag that starts at `start`, or -1. Quotes are respected. */
function tagEnd(html: string, start: number): number {
  const limit = Math.min(html.length, start + MAX_TAG_CHARS);
  let quote = '';
  for (let at = start + 1; at < limit; at += 1) {
    const char = html[at]!;
    if (quote !== '') {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return at;
    }
  }
  return -1;
}

/** Split a page into tags and text. Comments, doctypes, and raw text elements vanish. */
function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  const pushText = (text: string): void => {
    if (text !== '') tokens.push({ kind: 'text', name: '', noise: false, text });
  };
  while (at < html.length && tokens.length < MAX_TOKENS) {
    const lt = html.indexOf('<', at);
    if (lt === -1) {
      pushText(html.slice(at));
      break;
    }
    pushText(html.slice(at, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      at = end === -1 ? html.length : end + 3;
      continue;
    }
    const next = html[lt + 1] ?? '';
    if (next === '!' || next === '?') {
      // A doctype or instruction ends at the next ">" within the tag limit.
      // Without one, the window is skipped, so the scan stays linear.
      const window = html.slice(lt, lt + MAX_TAG_CHARS);
      const end = window.indexOf('>');
      at = end === -1 ? lt + window.length : lt + end + 1;
      continue;
    }
    const isClose = next === '/';
    const letter = html[lt + (isClose ? 2 : 1)] ?? '';
    if (!/[a-zA-Z]/.test(letter)) {
      pushText('<');
      at = lt + 1;
      continue;
    }
    const end = tagEnd(html, lt);
    if (end === -1) {
      // An unfinished tag: the scanned window is text, so the scan stays linear.
      const stop = Math.min(html.length, lt + MAX_TAG_CHARS);
      pushText(html.slice(lt, stop));
      at = stop;
      continue;
    }
    const inner = html.slice(lt + (isClose ? 2 : 1), end).replace(/\/$/, '');
    const space = inner.search(/[\s/]/);
    const name = (space === -1 ? inner : inner.slice(0, space)).toLowerCase();
    const attributes = space === -1 ? '' : inner.slice(space);
    at = end + 1;
    if (isClose) {
      tokens.push({ kind: 'close', name, noise: false, text: '' });
      continue;
    }
    tokens.push({ kind: 'open', name, noise: isNoise(name, attributes), text: '' });
    if (RAW_TEXT_TAGS.has(name) && !html.slice(lt, end).endsWith('/')) {
      at = rawTextEnd(html, name, at);
    }
  }
  return tokens;
}

/** The tokens of the first element named `name`, without its own tags. Null when there is none. */
function scopeOf(tokens: readonly Token[], name: string): Token[] | null {
  const start = tokens.findIndex((t) => t.kind === 'open' && t.name === name && !t.noise);
  if (start === -1) return null;
  let depth = 0;
  for (let at = start; at < tokens.length; at += 1) {
    const token = tokens[at]!;
    if (token.name !== name) continue;
    if (token.kind === 'open') depth += 1;
    else if (token.kind === 'close') {
      depth -= 1;
      if (depth === 0) return tokens.slice(start + 1, at);
    }
  }
  return tokens.slice(start + 1);
}

type BlockKind = 'heading' | 'paragraph' | 'item';

interface Block {
  kind: BlockKind;
  level: number;
  /** For a list item: the item's number in an ordered list, or 0 for a bullet. */
  number: number;
  indent: number;
  text: string;
}

/** Markdown that must not read as structure or emphasis in what a page says. */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\*]/g, (c) => `\\${c}`);
}

const DATA_URI = /data:[a-zA-Z0-9.+/-]*(?:;[a-zA-Z0-9=.+-]*)*,[^\s"')]*/g;

/** Text the page holds that is not about the recipe: base64 media and the like. */
function dropEncodedMedia(text: string): string {
  return text
    .replace(DATA_URI, ' ')
    .split(' ')
    .filter((word) => !(word.length >= 200 && /^[A-Za-z0-9+/=_-]+$/.test(word)))
    .join(' ');
}

/** One block of text, cleaned. The raw text may hold entities, and decoded markup is stripped. */
function cleanBlock(raw: string): string {
  // Again after decoding: an entity can hide the start of a data address.
  return escapeMarkdown(cleanTextLine(dropEncodedMedia(htmlToText(dropEncodedMedia(raw)))));
}

/** Read the blocks of text in a run of tokens. */
function readBlocks(tokens: readonly Token[]): Block[] {
  const blocks: Block[] = [];
  const stack: { name: string; drop: boolean }[] = [];
  const lists: { ordered: boolean; count: number }[] = [];
  let dropping = 0;
  // The stack index of the outermost dropped element, or -1.
  let dropFrom = -1;
  let buffer = '';
  let current: { kind: BlockKind; level: number; number: number; indent: number } = {
    kind: 'paragraph',
    level: 0,
    number: 0,
    indent: 0,
  };

  const flush = (): void => {
    const text = cleanBlock(buffer);
    buffer = '';
    if (text !== '') blocks.push({ ...current, text });
    current = { kind: 'paragraph', level: 0, number: 0, indent: 0 };
  };

  for (const token of tokens) {
    if (token.kind === 'text') {
      if (dropping === 0) buffer += token.text;
      continue;
    }
    const { name } = token;
    if (token.kind === 'open') {
      if (VOID_TAGS.has(name)) {
        if (dropping === 0 && (name === 'br' || name === 'hr')) {
          if (name === 'hr') flush();
          else buffer += ' ';
        }
        continue;
      }
      // Past the depth limit an element is not tracked: it has no children
      // and drops nothing, so the rest of the page is not lost.
      if (stack.length >= MAX_DEPTH) continue;
      const drop = DROP_TAGS.has(name) || token.noise;
      stack.push({ name, drop });
      if (drop) {
        if (dropping === 0) {
          flush();
          dropFrom = stack.length - 1;
        }
        dropping += 1;
        continue;
      }
      if (dropping > 0 || !BLOCK_TAGS.has(name)) continue;
      flush();
      if (name === 'ul' || name === 'ol') lists.push({ ordered: name === 'ol', count: 0 });
      else if (/^h[1-6]$/.test(name)) {
        current = { kind: 'heading', level: Number(name.slice(1)), number: 0, indent: 0 };
      } else if (name === 'li') {
        const list = lists[lists.length - 1];
        if (list !== undefined) list.count += 1;
        current = {
          kind: 'item',
          level: 0,
          number: list?.ordered ? list.count : 0,
          indent: Math.min(Math.max(lists.length - 1, 0), 4),
        };
      }
      continue;
    }
    // A closing tag pops to the nearest open element of that name. One that
    // was never opened is ignored.
    let from = stack.length - 1;
    while (from >= 0 && stack[from]!.name !== name) from -= 1;
    if (from < 0) continue;
    // A stray close tag inside a dropped element must not end the drop early.
    if (dropping > 0 && from < dropFrom) continue;
    const popped = stack.splice(from);
    const droppedHere = popped.filter((entry) => entry.drop).length;
    if (droppedHere > 0) {
      dropping = Math.max(0, dropping - droppedHere);
      if (dropping === 0) dropFrom = -1;
      continue;
    }
    if (dropping > 0) continue;
    if (BLOCK_TAGS.has(name)) flush();
    if (name === 'ul' || name === 'ol') lists.pop();
  }
  flush();
  return blocks;
}

function renderBlock(block: Block): string {
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(Math.min(block.level, 6))} ${block.text}`;
    case 'item': {
      const marker = block.number > 0 ? `${block.number}.` : '-';
      return `${'  '.repeat(block.indent)}${marker} ${block.text}`;
    }
    default:
      return escapeLead(block.text);
  }
}

/** A line that starts like a list item or a heading is escaped, so it stays a paragraph. */
function escapeLead(line: string): string {
  return line.replace(/^(#{1,6}\s|[-+]\s|\d+[.)]\s)/, (start) => `\\${start}`);
}

function pageTitle(html: string): string {
  // Bounded on both sides, so a page of repeated "<title" cannot make it slow.
  const found = /<title\b[^<>]{0,200}>([^<]{0,1000})<\/title>/i.exec(html);
  return found === null ? '' : cleanTextLine(htmlToText(found[1]!));
}

/** The recipe part: title, servings, time, ingredients, and steps. Empty without recipe data. */
function recipeLines(html: string, pageUrl: string): { lines: string[]; seen: Set<string> } {
  const recipe = extractRecipeFromHtml(html, pageUrl);
  const seen = new Set<string>();
  if (recipe === null) return { lines: [], seen };
  const clean = (text: string): string => escapeMarkdown(cleanTextLine(text));
  const lines: string[] = [`# ${clean(recipe.title)}`, ''];
  seen.add(recipe.title.toLowerCase());
  if (recipe.servings !== null) lines.push(`Servings: ${recipe.servings}`);
  if (recipe.activeMinutes !== null) lines.push(`Time: ${recipe.activeMinutes} minutes`);
  if (recipe.servings !== null || recipe.activeMinutes !== null) lines.push('');
  if (recipe.ingredients.length > 0) {
    lines.push('## Ingredients', '');
    for (const line of recipe.ingredients) {
      lines.push(`- ${clean(line)}`);
      seen.add(cleanTextLine(line).toLowerCase());
    }
    lines.push('');
  }
  if (recipe.steps.length > 0) {
    lines.push('## Steps', '');
    recipe.steps.forEach((step, index) => {
      lines.push(`${index + 1}. ${clean(step)}`);
      seen.add(cleanTextLine(step).toLowerCase());
    });
    lines.push('');
  }
  return { lines, seen };
}

export interface ReaderView {
  /** Minimal Markdown: headings, paragraphs, lists. Never HTML. */
  markdown: string;
  /** True when the text was cut at the limit. A marker line ends the text. */
  truncated: boolean;
}

/**
 * Turn a fetched page into minimal Markdown. `pageUrl` is the address the page
 * was fetched from. At most `maxChars` characters come back, a truncation
 * marker included. Never throws.
 */
export function readerView(
  html: string,
  pageUrl: string,
  maxChars: number = READER_VIEW_MAX_CHARS,
): ReaderView {
  const page = html.length > MAX_INPUT_CHARS ? html.slice(0, MAX_INPUT_CHARS) : html;
  const { lines, seen } = recipeLines(page, pageUrl);
  if (lines.length === 0) {
    const title = pageTitle(page);
    if (title !== '') {
      lines.push(`# ${escapeMarkdown(title)}`, '');
      seen.add(title.toLowerCase());
    }
  }

  const tokens = tokenize(page);
  const scope = scopeOf(tokens, 'main') ?? scopeOf(tokens, 'article') ?? tokens;
  for (const block of readBlocks(scope)) {
    // The recipe's own lines and the title were written above already.
    if (seen.has(block.text.replace(/\\([\\*])/g, '$1').toLowerCase())) continue;
    seen.add(block.text.replace(/\\([\\*])/g, '$1').toLowerCase());
    lines.push(renderBlock(block));
    // A list stays tight. Anything else gets a blank line.
    if (block.kind !== 'item') lines.push('');
  }

  return capMarkdown(lines.join('\n'), maxChars);
}

/**
 * Plain text, such as a caption or a shared note, as Markdown that shows the
 * text as written: one block for each line, with every character that could
 * read as structure or emphasis escaped. Unsafe characters are removed.
 * At most `maxChars` characters come back, a truncation marker included.
 */
export function plainTextToMarkdown(
  text: string,
  maxChars: number = READER_VIEW_MAX_CHARS,
): ReaderView {
  const clipped = text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) : text;
  const lines = clipped
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => escapeLead(escapeMarkdown(cleanTextLine(line))));
  return capMarkdown(lines.join('\n'), maxChars);
}

/** Collapse blank runs, and cut to `maxChars` with a marker line. */
export function capMarkdown(joined: string, maxChars: number): ReaderView {
  const markdown = joined.replace(/\n{3,}/g, '\n\n').trim();
  if (markdown.length <= maxChars) return { markdown, truncated: false };
  const marker = `\n\n[Cut here: the source is longer than ${maxChars} characters.]`;
  const keep = Math.max(0, maxChars - marker.length);
  let end = keep;
  const last = markdown.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { markdown: `${markdown.slice(0, end).trimEnd()}${marker}`, truncated: true };
}
