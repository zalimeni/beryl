// Find the address of a recipe's picture on a page. Pure.
//
// The order is: the `image` of the Recipe node that the import reads, then
// the page's `og:image`, then `twitter:image`. The result is only an
// address, as text. It is never opened here and never sent to the browser:
// the server fetches it through the guarded fetch (see fetch-image.ts) and
// stores a copy. The page is untrusted, so an address that is not http or
// https, or is too long, is dropped.

import { findRecipeNodes, resolveRef, walkGraph, type IdIndex } from './find-recipe';
import { decodeEntities, textOf } from './html-text';
import { isObject, own } from './json';
import { readJsonLd } from './json-ld';
import { ingredientLines } from './lines';
import { MAX_URL_LENGTH } from './url-guard';

const MAX_DEPTH = 4;
const MAX_CANDIDATES = 20;
// The head of a page holds the meta tags. A scan this long covers real
// pages and keeps work bounded on a hostile one.
const MAX_META_SCAN = 400_000;
const MAX_OPEN_TAG = 4000;

/** An http or https address, resolved against the page, or null. */
export function webImageAddress(value: unknown, pageUrl: string): string | null {
  if (typeof value !== 'string') return null;
  const text = decodeEntities(value).trim();
  if (text === '' || text.length > MAX_URL_LENGTH) return null;
  try {
    const url = new URL(text, pageUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username !== '' || url.password !== '') return null;
    url.hash = '';
    return url.href.length <= MAX_URL_LENGTH ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The first picture address in a schema.org `image` value: a string, an
 * ImageObject (`url`, else `contentUrl`), a `{"@id": ...}` reference, or a
 * list of these. The first usable entry wins.
 */
function imageFrom(value: unknown, index: IdIndex, pageUrl: string, depth: number): string | null {
  if (depth > MAX_DEPTH) return null;
  if (typeof value === 'string') return webImageAddress(value, pageUrl);
  if (Array.isArray(value)) {
    for (const item of value.slice(0, MAX_CANDIDATES)) {
      const found = imageFrom(item, index, pageUrl, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }
  const node = resolveRef(value, index);
  if (!isObject(node)) return null;
  for (const key of ['url', 'contentUrl']) {
    const found = imageFrom(own(node, key), index, pageUrl, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

/** The picture address in the JSON-LD Recipe node the import reads, or null. */
function recipeNodeImage(html: string, pageUrl: string): string | null {
  const { values: roots } = readJsonLd(html);
  const graph = walkGraph(roots);
  for (const node of findRecipeNodes(roots, graph.index)) {
    // The same node the import reads: a title and at least one ingredient.
    if (textOf(own(node, 'name')) === '' || ingredientLines(node).items.length === 0) continue;
    return imageFrom(own(node, 'image'), graph.index, pageUrl, 0);
  }
  return null;
}

/** `name` or `property` and `content` of every meta tag, in page order. */
function metaTags(html: string): Array<{ key: string; content: string }> {
  const found: Array<{ key: string; content: string }> = [];
  const text = html.length > MAX_META_SCAN ? html.slice(0, MAX_META_SCAN) : html;
  const scan = /<!--|<script(?=[\s/>])|<style(?=[\s/>])|<meta(?=[\s/>])/gi;
  for (let match = scan.exec(text); match !== null; match = scan.exec(text)) {
    const token = match[0].toLowerCase();
    if (token === '<!--') {
      const close = text.indexOf('-->', match.index + 4);
      if (close === -1) break;
      scan.lastIndex = close + 3;
      continue;
    }
    if (token === '<script' || token === '<style') {
      // Skip the body, so text inside a script never reads as a tag.
      const closer = new RegExp(`</${token.slice(1)}(?=[\\s/>])`, 'gi');
      closer.lastIndex = scan.lastIndex;
      const close = closer.exec(text);
      if (close === null) break;
      scan.lastIndex = close.index + close[0].length;
      continue;
    }
    const end = tagEnd(text, scan.lastIndex);
    if (end === -1) continue;
    const attributes = readAttributes(text.slice(scan.lastIndex, end));
    scan.lastIndex = end + 1;
    const key = (attributes.get('property') ?? attributes.get('name') ?? '').trim().toLowerCase();
    const content = attributes.get('content');
    if (key !== '' && content !== undefined) found.push({ key, content });
  }
  return found;
}

/** Index of the ">" that ends an open tag, ignoring ">" inside quotes. */
function tagEnd(text: string, from: number): number {
  let quote: string | null = null;
  const limit = Math.min(text.length, from + MAX_OPEN_TAG);
  for (let at = from; at < limit; at += 1) {
    const char = text.charAt(at);
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return at;
    }
  }
  return -1;
}

const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Attribute names (lower case) to values. The first of a repeated name wins. */
function readAttributes(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of text.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? '').toLowerCase();
    const value = match[2] ?? match[3] ?? match[4];
    if (value !== undefined && !map.has(name)) map.set(name, value);
  }
  return map;
}

const META_ORDER = ['og:image', 'og:image:secure_url', 'og:image:url', 'twitter:image'];

/**
 * The address of the recipe's picture, or null. `pageUrl` is the address the
 * page was fetched from, used to resolve a relative address. Never throws.
 */
export function findRecipeImageUrl(html: string, pageUrl: string): string | null {
  const fromRecipe = recipeNodeImage(html, pageUrl);
  if (fromRecipe !== null) return fromRecipe;
  const tags = metaTags(html);
  for (const wanted of META_ORDER) {
    for (const tag of tags) {
      if (tag.key !== wanted) continue;
      const found = webImageAddress(tag.content, pageUrl);
      if (found !== null) return found;
    }
  }
  return null;
}
