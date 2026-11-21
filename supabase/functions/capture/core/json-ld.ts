// GENERATED from packages/core/src/recipe-import/json-ld.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Find and read `<script type="application/ld+json">` blocks.
//
// This is a scanner, not an HTML parser. It walks the page once, skips
// comments, and jumps over the body of every script. Real pages hold a lot of
// slightly broken JSON-LD, so reading is forgiving but never throws.

import { decodeEntities } from './html-text.ts';
import { LIMITS } from './limits.ts';

const MIME = 'application/ld+json';
// A script's open tag is never this long. Past it, this is not a tag.
const MAX_OPEN_TAG = 4000;

/** The text of every JSON-LD script block, in page order. */
export function extractJsonLdBlocks(html: string): string[] {
  const blocks: string[] = [];
  const start = /<!--|<script(?=[\s/>])/gi;
  const end = /<\/script(?=[\s/>])/gi;

  for (let match = start.exec(html); match !== null; match = start.exec(html)) {
    if (match[0] === '<!--') {
      const close = html.indexOf('-->', match.index + 4);
      if (close === -1) break;
      start.lastIndex = close + 3;
      continue;
    }

    const tagEnd = findTagEnd(html, start.lastIndex);
    if (tagEnd === -1) continue;
    const attributes = html.slice(start.lastIndex, tagEnd);
    const bodyStart = tagEnd + 1;

    end.lastIndex = bodyStart;
    const close = end.exec(html);
    const bodyEnd = close ? close.index : html.length;
    // Skip the body of every script, so script text never looks like markup.
    start.lastIndex = close ? end.lastIndex : html.length;

    if (scriptType(attributes) === MIME) blocks.push(html.slice(bodyStart, bodyEnd));
  }
  return blocks;
}

/** Index of the ">" that ends an open tag, ignoring ">" inside quotes. */
function findTagEnd(html: string, from: number): number {
  let quote: string | null = null;
  const limit = Math.min(html.length, from + MAX_OPEN_TAG);
  for (let index = from; index < limit; index += 1) {
    const char = html.charAt(index);
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return index;
    }
  }
  return -1;
}

function scriptType(attributes: string): string | null {
  const match = /(?:^|[\s/])type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes);
  const value = match?.[1] ?? match?.[2] ?? match?.[3];
  return value === undefined ? null : (value.split(';')[0] ?? '').trim().toLowerCase();
}

// Wrappers some sites put around the JSON: comments and CDATA.
const LEADING_WRAPPER = /^(?:<!--|\/\*\s*<!\[CDATA\[\s*\*\/|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)\s*/;
// The input is trimmed before this runs, so the pattern needs no leading `\s*`.
// That `\s*` made the search quadratic on a long run of white space.
const TRAILING_WRAPPER = /(?:-->|\/\*\s*\]\]>\s*\*\/|\/\/\s*\]\]>|\]\]>)$/;

function unwrap(text: string): string {
  let current = text.replace(/^\ufeff/, '').trim();
  for (let round = 0; round < 6; round += 1) {
    const next = current.replace(LEADING_WRAPPER, '').trim().replace(TRAILING_WRAPPER, '').trim();
    if (next === current) break;
    current = next;
  }
  return current;
}

/**
 * Raw line breaks and tabs inside a JSON string are invalid, but common.
 * Escape them so the text parses.
 */
function escapeControlCharacters(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (!inString) {
      if (char === '"') inString = true;
      out += char;
    } else if (escaped) {
      escaped = false;
      out += code < 0x20 ? ' ' : char;
    } else if (char === '\\') {
      escaped = true;
      out += char;
    } else if (char === '"') {
      inString = false;
      out += char;
    } else if (code < 0x20) {
      out += char === '\n' ? '\\n' : char === '\r' ? '\\r' : char === '\t' ? '\\t' : ' ';
    } else {
      out += char;
    }
  }
  return out;
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseLoosely(text: string): unknown {
  return tryParse(text) ?? tryParse(escapeControlCharacters(text));
}

/** The span from the first "{" or "[" to the last "}" or "]". Drops junk around it. */
function outerValue(text: string): string | null {
  const open = text.search(/[{[]/);
  const close = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  return open !== -1 && close > open ? text.slice(open, close + 1) : null;
}

/**
 * True when brackets nest deeper than `max`, outside strings. Checked before
 * parsing, so a hostile block never builds a deep structure.
 */
export function exceedsDepth(text: string, max: number = LIMITS.jsonDepth): boolean {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"' || char === '\n') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      depth += 1;
      if (depth > max) return true;
    } else if (char === '}' || char === ']') {
      depth = Math.max(0, depth - 1);
    }
  }
  return false;
}

/**
 * Read one block's text as JSON. Returns the parsed object or array, or
 * `undefined` when the block cannot be read. It tolerates comment and CDATA
 * wrappers, text before or after the JSON, raw line breaks inside strings,
 * and JSON that was HTML-escaped (`&quot;`).
 */
export function parseJsonLdBlock(text: string): unknown {
  const unwrapped = unwrap(text);
  if (exceedsDepth(unwrapped)) return undefined;
  const attempts = [unwrapped];
  const trimmed = outerValue(unwrapped);
  if (trimmed !== null && trimmed !== unwrapped) attempts.push(trimmed);
  if (unwrapped.includes('&')) attempts.push(decodeEntities(trimmed ?? unwrapped));

  for (const attempt of attempts) {
    const value = parseLoosely(attempt);
    if (typeof value === 'object' && value !== null) return value;
  }
  return undefined;
}

export interface JsonLdResult {
  /** The parsed objects and arrays, in page order. */
  values: unknown[];
  /** True when a block was left out for being too large, too deep, or too many. */
  skipped: boolean;
}

/**
 * Every readable JSON-LD value on the page. Blocks that fail to parse are
 * skipped. At most 20 blocks are looked at, and at most 500,000 characters of
 * JSON-LD are read in all. A block that does not fit in what is left is
 * skipped, so one huge block cannot starve the rest or use up memory.
 */
export function readJsonLd(html: string): JsonLdResult {
  const result: JsonLdResult = { values: [], skipped: false };
  const blocks = extractJsonLdBlocks(html);
  let budget: number = LIMITS.jsonLdChars;
  for (const [position, block] of blocks.entries()) {
    if (position >= LIMITS.jsonLdBlocks) {
      result.skipped = true;
      break;
    }
    if (block.length > budget) {
      result.skipped = true;
      continue;
    }
    budget -= block.length;
    if (exceedsDepth(block)) {
      result.skipped = true;
      continue;
    }
    const value = parseJsonLdBlock(block);
    if (value !== undefined) result.values.push(value);
  }
  return result;
}
