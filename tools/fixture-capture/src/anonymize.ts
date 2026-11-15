// Turn a page's JSON-LD blocks into an anonymized structure page.
//
// Kept: keys, nesting, `@type` values, numbers, booleans, null, ISO 8601
// durations, yield and nutrition digits, vocabulary terms, how the script
// blocks were embedded. Replaced: every other string, and every URL.

import { extractJsonLdBlocks, parseJsonLdBlock } from '@beryl/core';
import { fillString } from './filler';

const DURATION = /^P(?:\d+(?:[.,]\d+)?[YMWD])*(?:T(?:\d+(?:[.,]\d+)?[HMS])+)?$/;
const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const ID_FRAGMENTS = new Set([
  'recipe',
  'webpage',
  'website',
  'article',
  'person',
  'organization',
  'breadcrumb',
  'primaryimage',
  'image',
  'logo',
  'video',
  'author',
  'publisher',
  'richsnippet',
  'comment',
]);
const YIELD_WORDS = new Set([
  'serves',
  'serving',
  'servings',
  'makes',
  'make',
  'yield',
  'yields',
  'portion',
  'portions',
  'people',
  'person',
  'persons',
  'piece',
  'pieces',
  'slice',
  'slices',
  'item',
  'items',
  'to',
  'or',
]);
const NUTRITION_UNITS = new Set([
  'calories',
  'kcal',
  'kilocalories',
  'cal',
  'g',
  'mg',
  'gram',
  'grams',
  'milligrams',
  'kj',
]);

type Path = readonly string[];

class Anonymizer {
  private readonly urls = new Map<string, string>();
  private keys = 0;

  /** The same address always gets the same replacement, so `@id` links still match. */
  private url(raw: string): string {
    const [base = '', ...rest] = raw.split('#');
    let mapped = this.urls.get(base);
    if (mapped === undefined) {
      const segments = base
        .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
        .split('?')[0]!
        .split('/')
        .filter(Boolean);
      const depth = Math.min(segments.length, 6);
      const path = Array.from({ length: depth }, (_, at) => `p${at + 1}`).join('/');
      mapped = `https://example.com/${path}${path ? '/' : ''}n${this.urls.size + 1}`;
      this.urls.set(base, mapped);
    }
    if (rest.length === 0) return mapped;
    const fragment = rest.join('#');
    const kept = ID_FRAGMENTS.has(fragment.toLowerCase()) ? fragment : `f${fragment.length}`;
    return `${mapped}#${kept}`;
  }

  /** A vocabulary address such as https://schema.org/Recipe keeps its last term. */
  private vocabulary(raw: string): string | null {
    const match = /^https?:\/\/(?:www\.)?schema\.org\/?(.*)$/i.exec(raw);
    if (!match) return null;
    const term = (match[1] ?? '').replace(/[^A-Za-z0-9_/]/g, '').slice(0, 40);
    return `https://example.com/${term}`;
  }

  private text(value: string): string {
    if (/^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|mailto:)/i.test(value.trim())) {
      return this.vocabulary(value.trim()) ?? this.url(value.trim());
    }
    return fillString(value);
  }

  private yieldText(value: string): string {
    return value
      .replace(/[\p{L}\p{M}]+/gu, (word) =>
        YIELD_WORDS.has(word.toLowerCase()) ? word : fillString(word),
      )
      .replace(/</g, '&lt;');
  }

  private nutritionText(value: string): string {
    return value.replace(/[\p{L}\p{M}]+/gu, (word) =>
      NUTRITION_UNITS.has(word.toLowerCase()) ? word : fillString(word),
    );
  }

  private string(value: string, path: Path): string {
    const key = path[path.length - 1] ?? '';
    if (key === '@type') return this.typeName(value);
    if (key === '@context') return this.vocabulary(value) ?? this.url(value);
    if (key === '@id') return this.text(value);
    if (DURATION.test(value)) return value;
    if (PLAIN_NUMBER.test(value.trim())) return value;
    if (ISO_DATE.test(value)) return `2000-01-01${value.slice(10).replace(/\d/g, '0')}`;
    if (path.includes('recipeYield')) return this.yieldText(value);
    if (path.includes('nutrition')) return this.nutritionText(value);
    if (path.some((part) => part === 'recipeIngredient' || part === 'ingredients')) {
      return fillString(value);
    }
    return this.text(value);
  }

  private typeName(value: string): string {
    const tail = value.split('/').pop() ?? '';
    const safe = /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(tail) ? tail : 'Thing';
    return value.includes('/') ? `https://example.com/${safe}` : safe;
  }

  private key(key: string): string {
    if (/^[@A-Za-z0-9_.:-]{1,40}$/.test(key)) return key;
    this.keys += 1;
    return `key${this.keys}`;
  }

  value(value: unknown, path: Path = []): unknown {
    if (typeof value === 'string') return this.string(value, path);
    if (Array.isArray(value)) return value.map((entry) => this.value(entry, path));
    if (typeof value === 'object' && value !== null) {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        out[this.key(key)] = this.value(entry, [...path, key]);
      }
      return out;
    }
    return value;
  }

  /** Letters become "x", digits stay, punctuation stays. For a block that is not JSON. */
  mask(text: string): string {
    return text.replace(/[\p{L}\p{M}]/gu, 'x').replace(/<\/script/gi, '</x');
  }
}

// How the JSON sat inside the script block.
const WRAPPERS: [RegExp, string, string][] = [
  [/^\s*<!--/, '<!--\n', '\n-->'],
  [/^\s*\/\*\s*<!\[CDATA\[\s*\*\//, '/*<![CDATA[*/\n', '\n/*]]>*/'],
  [/^\s*\/\/\s*<!\[CDATA\[/, '//<![CDATA[\n', '\n//]]>'],
  [/^\s*<!\[CDATA\[/, '<![CDATA[\n', '\n]]>'],
];

function wrapperFor(body: string): [string, string] {
  for (const [pattern, open, close] of WRAPPERS) if (pattern.test(body)) return [open, close];
  return ['', ''];
}

const SAFE_TYPE = /^[A-Za-z0-9/+.;= -]{1,60}$/;

/** Keep the script tag's attribute names and its type. Replace other values. */
export function anonymizeOpenTag(openTag: string): string {
  const attributes = openTag.replace(/^<script/i, '').replace(/>$/, '');
  const kept = [...attributes.matchAll(/([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g)]
    .map((m) => {
      const name = (m[1] ?? '').toLowerCase();
      if (!/^[a-z][a-z0-9:_-]{0,30}$/.test(name)) return null;
      const raw = m[2];
      if (raw === undefined) return name;
      const quote = /^["']/.test(raw) ? raw.charAt(0) : '';
      const inner = quote ? raw.slice(1, -1) : raw;
      const value = name === 'type' && SAFE_TYPE.test(inner) ? inner : 'x';
      return `${name}=${quote}${value}${quote}`;
    })
    .filter((entry): entry is string => entry !== null);
  return `<script ${kept.join(' ')}>`.replace(' >', '>');
}

/** The open tag that precedes `body`, searched forward from `cursor`. */
function openTagBefore(html: string, body: string, cursor: number): [string, number] {
  const at = body === '' ? -1 : html.indexOf(body, cursor);
  if (at === -1) return ['<script type="application/ld+json">', cursor];
  const start = html.lastIndexOf('<script', at);
  return [html.slice(start, at), at + body.length];
}

export interface StructurePage {
  html: string;
  /** How many blocks were found, and how many could be read as JSON. */
  blocks: number;
  readable: number;
}

/** Build the anonymized structure page for one fetched page. */
export function buildStructurePage(html: string): StructurePage {
  const anonymizer = new Anonymizer();
  const bodies = extractJsonLdBlocks(html);
  let cursor = 0;
  let readable = 0;
  const scripts = bodies.map((body) => {
    const [openTag, next] = openTagBefore(html, body, cursor);
    cursor = next;
    const [open, close] = wrapperFor(body);
    const parsed = parseJsonLdBlock(body);
    let content: string;
    if (parsed === undefined) {
      content = anonymizer.mask(body.trim());
    } else {
      readable += 1;
      const pretty = /\n/.test(body.trim()) ? 2 : undefined;
      content = JSON.stringify(anonymizer.value(parsed), null, pretty);
      if (body.includes('&quot;') && !body.includes('"')) content = content.replace(/"/g, '&quot;');
    }
    return `${anonymizeOpenTag(openTag)}${open}${content}${close}</script>`;
  });
  const page = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>Example</title>',
    ...scripts,
    '</head>',
    '<body>',
    '<p>Example</p>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
  return { html: page, blocks: bodies.length, readable };
}
