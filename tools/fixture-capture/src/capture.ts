import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractRecipeFromHtml, htmlToText, ingredientLines, readJsonLd } from '@beryl/core';
import { findRecipeNodes, walkGraph } from '@beryl/core/src/recipe-import/find-recipe';
import { buildStructurePage } from './anonymize';
import { getPage, sameSite, type FetchFn } from './http';
import { isAllowed } from './robots';

export const STATUSES = [
  'ok',
  'robots-disallowed',
  'fetch-failed',
  'no-recipe',
  'too-large',
  'invalid-entry',
  'host-limit',
] as const;
export type Status = (typeof STATUSES)[number];

export interface Entry {
  url: string;
  category: string;
  style: string;
}

export interface IngredientLine {
  /** The string exactly as the page gave it (tags and entities included). */
  raw: string;
  /** The cleaned text form. */
  text: string;
  category: string;
  style: string;
}

export interface Summary {
  entries: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, Record<string, number>>;
  ingredientLines: number;
  structures: number;
}

export interface CaptureResult {
  lines: IngredientLine[];
  structures: string[];
  summary: Summary;
}

export interface Deps {
  fetchFn: FetchFn;
  sleep: (ms: number) => Promise<void>;
  /** Gets the index, category, and status. Nothing else is ever logged. */
  log: (index: number, category: string, status: Status) => void;
  random: () => number;
  pauseMs: number;
}

export const MAX_PER_HOST = 2;
const LABEL = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ROBOTS_MAX_BYTES = 512 * 1024;

function parseEntry(value: unknown): { url: URL; category: string; style: string } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { url, category, style } = value as Record<string, unknown>;
  if (typeof url !== 'string' || typeof category !== 'string' || typeof style !== 'string') {
    return null;
  }
  if (!LABEL.test(category) || !LABEL.test(style)) return null;
  try {
    const parsed = new URL(url);
    const hostIsName = /[a-z]/i.test(parsed.hostname) && !parsed.hostname.endsWith('.local');
    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return null;
    if (parsed.port !== '' || !hostIsName || parsed.hostname === 'localhost') return null;
    return { url: parsed, category, style };
  } catch {
    return null;
  }
}

type RobotsRule = (url: URL) => boolean;

async function robotsFor(url: URL, fetchFn: FetchFn): Promise<RobotsRule> {
  const outcome = await getPage(new URL('/robots.txt', url), {
    fetchFn,
    maxBytes: ROBOTS_MAX_BYTES,
  });
  if (outcome.kind === 'ok') {
    return (target) => isAllowed(outcome.body, target.pathname + target.search);
  }
  // A missing robots.txt means no rules. Any other failure means stay away.
  if (outcome.kind === 'failed' && (outcome.status === 404 || outcome.status === 410)) {
    return () => true;
  }
  return () => false;
}

/** Raw and cleaned ingredient strings of the Recipe node the extractor chose. */
function ingredientPairs(html: string, cleaned: readonly string[]): [string, string][] {
  const { values } = readJsonLd(html);
  const graph = walkGraph(values);
  for (const node of findRecipeNodes(values, graph.index)) {
    if (JSON.stringify(ingredientLines(node).items) !== JSON.stringify(cleaned)) continue;
    for (const key of ['recipeIngredient', 'ingredients']) {
      const list = (node as Record<string, unknown>)[key];
      if (!Array.isArray(list)) continue;
      const pairs: [string, string][] = [];
      for (const entry of list) {
        const raw =
          typeof entry === 'string'
            ? entry
            : typeof entry === 'object' && entry !== null
              ? String(
                  (entry as Record<string, unknown>).text ??
                    (entry as Record<string, unknown>).name ??
                    '',
                )
              : '';
        const text = htmlToText(raw);
        if (text !== '') pairs.push([raw, text]);
      }
      if (pairs.length === cleaned.length) return pairs;
    }
  }
  return cleaned.map((line) => [line, line]);
}

const hasAddress = (text: string): boolean => /https?:|www\./i.test(text);

function shuffle<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let at = out.length - 1; at > 0; at -= 1) {
    const other = Math.floor(random() * (at + 1));
    [out[at], out[other]] = [out[other] as T, out[at] as T];
  }
  return out;
}

export async function capture(input: unknown, deps: Deps): Promise<CaptureResult> {
  const list = Array.isArray(input) ? input : [];
  const summary: Summary = {
    entries: list.length,
    byStatus: {},
    byCategory: {},
    ingredientLines: 0,
    structures: 0,
  };
  const record = (index: number, category: string, status: Status): void => {
    summary.byStatus[status] = (summary.byStatus[status] ?? 0) + 1;
    const bucket = (summary.byCategory[category] ??= {});
    bucket[status] = (bucket[status] ?? 0) + 1;
    deps.log(index, category, status);
  };

  const perHost = new Map<string, number>();
  const robots = new Map<string, Promise<RobotsRule>>();
  const lines: IngredientLine[] = [];
  const structures: string[] = [];
  let requested = false;

  for (const [index, value] of list.entries()) {
    const entry = parseEntry(value);
    if (!entry) {
      record(index, 'unknown', 'invalid-entry');
      continue;
    }
    const { url, category, style } = entry;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const used = perHost.get(host) ?? 0;
    if (used >= MAX_PER_HOST) {
      record(index, category, 'host-limit');
      continue;
    }
    perHost.set(host, used + 1);

    if (requested) await deps.sleep(deps.pauseMs);
    requested = true;

    let rule = robots.get(host);
    if (!rule) {
      rule = robotsFor(url, deps.fetchFn);
      robots.set(host, rule);
    }
    const mayFetch = await rule;
    const page = await getPage(url, {
      fetchFn: deps.fetchFn,
      allow: (target) => sameSite(url, target) && mayFetch(target),
    });
    if (page.kind === 'disallowed') {
      record(index, category, 'robots-disallowed');
      continue;
    }
    if (page.kind === 'too-large') {
      record(index, category, 'too-large');
      continue;
    }
    if (page.kind === 'failed') {
      record(index, category, 'fetch-failed');
      continue;
    }

    const recipe = extractRecipeFromHtml(page.body, 'https://example.com/');
    if (!recipe) {
      record(index, category, 'no-recipe');
      continue;
    }
    structures.push(buildStructurePage(page.body).html);
    for (const [raw, text] of ingredientPairs(page.body, recipe.ingredients)) {
      if (hasAddress(raw) || hasAddress(text)) continue;
      lines.push({ raw, text, category, style });
    }
    record(index, category, 'ok');
  }

  const seen = new Set<string>();
  const unique = shuffle(lines, deps.random).filter((line) => {
    if (seen.has(line.text)) return false;
    seen.add(line.text);
    return true;
  });
  const shuffledStructures = shuffle(structures, deps.random);
  summary.ingredientLines = unique.length;
  summary.structures = shuffledStructures.length;
  return { lines: unique, structures: shuffledStructures, summary };
}

/** Write the three outputs and nothing else. */
export function writeOutputs(dir: string, result: CaptureResult): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'structures'), { recursive: true });
  writeFileSync(join(dir, 'ingredient-lines.json'), `${JSON.stringify(result.lines, null, 2)}\n`);
  writeFileSync(join(dir, 'summary.json'), `${JSON.stringify(result.summary, null, 2)}\n`);
  result.structures.forEach((html, at) => {
    writeFileSync(join(dir, 'structures', `${String(at + 1).padStart(2, '0')}.html`), html);
  });
}
