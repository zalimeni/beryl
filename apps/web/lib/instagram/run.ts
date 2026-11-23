// Import the posts of one Instagram collection. Pure apart from the injected
// dependencies, so it is tested with a mocked fetch and no database.
//
// The browser sends the post links it read from the export. The server does
// not trust them: each must be an instagram.com /p/ or /reel/ link, and the
// list is capped. Each page is fetched through the URL import's guarded
// fetch (SSRF checks, 8 s, 2 MB), one at a time with a pause between, and at
// most `postsPerRun` in one run. The caption is untrusted text: only the
// recipe read from it is kept.
//
// A caption that says the recipe is on a blog, with no ingredient list and
// exactly one link that is not an Instagram link, imports that page instead.
// The link goes through the URL import (same guard and limits). The recipe
// keeps the blog as its source and the post link in its notes. One link only:
// with two or more, we cannot tell which is the recipe, so the post fails.

import {
  captionFromInstagramHtml,
  captionToRecipe,
  findCaptionLinks,
  instagramPostUrlVariants,
  parseInstagramPostUrl,
  type CaptionRecipe,
  type CatalogIndex,
  type InstagramPostLink,
} from '@beryl/core';
import type { AttentionInput } from '../attention/validate';
import { buildIngredientRows, type RecipeIngredientRow } from '../recipes/build-rows';
import type { FetchResult } from '@beryl/core';
import type { ImportOutcome } from '../recipes/import/import-recipe';
import { DEFAULT_ROLE } from '../recipes/options';
import { parseRecipeForm, type RecipeFormValues, type RecipeInput } from '../recipes/validate';

export const INSTAGRAM_RUN_LIMITS = {
  /** Posts fetched in one run. The person runs it again for the rest. */
  postsPerRun: 50,
  /** Pause between two fetches, in milliseconds. */
  delayMs: 1000,
  /** Stop starting new fetches after this long, so the run ends inside the function limit. */
  timeBudgetMs: 240_000,
  /** Links accepted in one request. */
  links: 5000,
  /** Characters of the collection name kept for the report. */
  collectionName: 100,
} as const;

export interface RunRequest {
  links: InstagramPostLink[];
  /** Index of the first link to read. */
  start: number;
}

/** Check a request from the browser. Null when it is not usable. */
export function parseRunRequest(input: unknown): RunRequest | null {
  if (typeof input !== 'object' || input === null) return null;
  const { links, start } = input as { links?: unknown; start?: unknown };
  if (!Array.isArray(links) || links.length === 0) return null;
  if (links.length > INSTAGRAM_RUN_LIMITS.links) return null;
  const seen = new Set<string>();
  const parsed: InstagramPostLink[] = [];
  for (const raw of links) {
    if (typeof raw !== 'string') return null;
    const link = parseInstagramPostUrl(raw);
    if (link === null) return null;
    if (seen.has(link.code)) continue;
    seen.add(link.code);
    parsed.push(link);
  }
  if (typeof start !== 'number' || !Number.isInteger(start)) return null;
  if (start < 0 || start >= parsed.length) return null;
  return { links: parsed, start };
}

export type FailReason =
  | 'blocked'
  | 'timeout'
  | 'too-large'
  | 'not-html'
  | 'too-many-redirects'
  | 'unreachable'
  | 'invalid-url'
  | `http-${number}`
  | 'login-wall'
  | 'no-caption'
  | 'recipe-not-parsed'
  | 'several-links'
  | 'linked-page-failed'
  | 'linked-page-no-recipe'
  | 'invalid-recipe'
  | 'save-failed';

export interface ImportedPost {
  url: string;
  id: string;
  title: string;
  /** Where the recipe came from: the caption, or a page the caption linked to. */
  from: 'caption' | 'linked-page';
}

export interface FailedPost {
  url: string;
  reason: FailReason;
}

export interface RunReport {
  imported: ImportedPost[];
  noRecipe: string[];
  failed: FailedPost[];
  /** Posts skipped because a recipe with the same source link is saved. */
  alreadyImported: number;
  /** Where the next run starts, or null when every post was reached. */
  nextStart: number | null;
  total: number;
}

export interface RunDeps {
  /** The saved source links among `urls`. */
  findImported(urls: readonly string[]): Promise<Set<string>>;
  /** The guarded page fetch from URL import. */
  fetchPage(url: string): Promise<FetchResult>;
  /** The URL import of one page: fetch with the same guard and limits, read the recipe. Never throws. */
  importLinked(url: string): Promise<ImportOutcome>;
  loadIndex(): Promise<CatalogIndex>;
  /** Save with `save_recipe`, as not yet reviewed. Gives the new recipe's id. */
  save(
    input: RecipeInput,
    rows: readonly RecipeIngredientRow[],
  ): Promise<{ ok: true; value: string } | { ok: false; message: string }>;
  /**
   * Keep the picture a linked page showed, after the recipe is saved. Best
   * effort: a failure means no picture. Never throws.
   */
  attachImage?(recipeId: string, imageUrl: string): Promise<unknown>;
  /** True when an open To fix item already names this link. */
  hasOpenFailure(url: string): Promise<boolean>;
  recordFailure(item: AttentionInput): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

type PostOutcome =
  | { kind: 'recipe'; recipe: CaptionRecipe; author: string | null }
  | { kind: 'linked'; outcome: Extract<ImportOutcome, { ok: true }> }
  | { kind: 'no-recipe' }
  | { kind: 'failed'; reason: FailReason };

/** Import the one page a caption links to. Never throws. */
async function readLinkedPage(url: string, deps: RunDeps): Promise<PostOutcome> {
  let outcome: ImportOutcome;
  try {
    outcome = await deps.importLinked(url);
  } catch {
    return { kind: 'failed', reason: 'linked-page-failed' };
  }
  if (outcome.ok) return { kind: 'linked', outcome };
  return {
    kind: 'failed',
    reason: outcome.noRecipe ? 'linked-page-no-recipe' : 'linked-page-failed',
  };
}

/** Fetch one post page and read its caption. Never throws. */
async function readPost(link: InstagramPostLink, deps: RunDeps): Promise<PostOutcome> {
  let fetched: FetchResult;
  try {
    fetched = await deps.fetchPage(link.url);
  } catch {
    return { kind: 'failed', reason: 'unreachable' };
  }
  if (!fetched.ok) {
    const { failure } = fetched;
    const reason: FailReason =
      failure.kind === 'http-error' ? `http-${failure.status}` : failure.kind;
    return { kind: 'failed', reason };
  }
  const caption = captionFromInstagramHtml(fetched.html);
  if (caption === null) {
    const login = new URL(fetched.finalUrl).pathname.startsWith('/accounts/login');
    return { kind: 'failed', reason: login ? 'login-wall' : 'no-caption' };
  }
  const reading = captionToRecipe(caption.text);
  if (reading.kind === 'recipe') {
    return { kind: 'recipe', recipe: reading.recipe, author: caption.author };
  }
  if (reading.kind === 'no-recipe') return reading;
  const links = findCaptionLinks(caption.text);
  if (links.length === 0) return { kind: 'failed', reason: reading.reason };
  const [only] = links;
  if (links.length > 1 || only === undefined) return { kind: 'failed', reason: 'several-links' };
  return readLinkedPage(only, deps);
}

/** The editor's values for a linked page's recipe: the blog is the source, the post a note. */
export function linkedFormValues(values: RecipeFormValues, postUrl: string): RecipeFormValues {
  return { ...values, notes: `Saved from Instagram: ${postUrl}` };
}

/** The editor's values for a caption recipe: To try, with the post as its source. */
export function captionFormValues(
  recipe: CaptionRecipe,
  url: string,
  author: string | null,
): RecipeFormValues {
  return {
    title: recipe.title,
    sourceName: author === null ? 'Instagram' : `@${author} on Instagram`,
    sourceUrl: url,
    servings: '',
    activeMinutes: '',
    unattendedMinutes: '',
    role: DEFAULT_ROLE,
    status: 'to_try',
    rating: '',
    notes: '',
    ingredients: recipe.ingredients.join('\n'),
    steps: recipe.steps.join('\n'),
    tags: '',
    courses: '',
    excludeFromFixtures: '',
  };
}

const SUMMARIES: Partial<Record<FailReason, string>> = {
  'recipe-not-parsed': 'An Instagram post mentions a recipe, but we could not read one.',
  'several-links': 'An Instagram post links to several pages, so we could not pick the recipe.',
  'linked-page-failed': 'An Instagram post links to a page we could not read.',
  'linked-page-no-recipe': 'An Instagram post links to a page with no recipe we could read.',
};

/** The To fix item for a post that failed. It holds the link and a code, never caption text. */
export function instagramFailedItem(url: string, reason: FailReason): AttentionInput {
  return {
    kind: 'import_failed',
    summary: SUMMARIES[reason] ?? 'Import from an Instagram post did not finish.',
    detail: { url, reason, source: 'instagram' },
  };
}

/** Import posts from `request.start`. One post failing never stops the others. */
export async function runInstagramImport(request: RunRequest, deps: RunDeps): Promise<RunReport> {
  const started = deps.now();
  const { links } = request;
  const saved = await deps.findImported(links.flatMap(instagramPostUrlVariants));
  const report: RunReport = {
    imported: [],
    noRecipe: [],
    failed: [],
    alreadyImported: 0,
    nextStart: null,
    total: links.length,
  };
  let index: CatalogIndex | null = null;
  let fetchedCount = 0;

  const fail = async (url: string, reason: FailReason): Promise<void> => {
    report.failed.push({ url, reason });
    try {
      if (!(await deps.hasOpenFailure(url)))
        await deps.recordFailure(instagramFailedItem(url, reason));
    } catch {
      console.error('record instagram failure failed');
    }
  };

  let position = request.start;
  for (; position < links.length; position += 1) {
    const link = links[position];
    if (link === undefined) break;
    if (instagramPostUrlVariants(link).some((url) => saved.has(url))) {
      report.alreadyImported += 1;
      continue;
    }
    if (fetchedCount >= INSTAGRAM_RUN_LIMITS.postsPerRun) break;
    if (deps.now() - started > INSTAGRAM_RUN_LIMITS.timeBudgetMs) break;
    if (fetchedCount > 0) await deps.sleep(INSTAGRAM_RUN_LIMITS.delayMs);
    fetchedCount += 1;

    const outcome = await readPost(link, deps);
    if (outcome.kind === 'no-recipe') {
      report.noRecipe.push(link.url);
      continue;
    }
    if (outcome.kind === 'failed') {
      await fail(link.url, outcome.reason);
      continue;
    }
    let from: ImportedPost['from'] = 'caption';
    let values: RecipeFormValues;
    let imageUrl: string | null = null;
    if (outcome.kind === 'linked') {
      from = 'linked-page';
      // The page may be saved already, from URL import or an earlier run.
      let known: Set<string>;
      try {
        known = await deps.findImported(outcome.outcome.lookupUrls);
      } catch {
        await fail(link.url, 'save-failed');
        continue;
      }
      if (outcome.outcome.lookupUrls.some((url) => known.has(url))) {
        report.alreadyImported += 1;
        continue;
      }
      values = linkedFormValues(outcome.outcome.values, link.url);
      imageUrl = outcome.outcome.imageUrl;
    } else {
      values = captionFormValues(outcome.recipe, link.url, outcome.author);
    }
    const parsed = parseRecipeForm(values);
    if (!parsed.ok) {
      await fail(link.url, 'invalid-recipe');
      continue;
    }
    index ??= await deps.loadIndex();
    const rows = buildIngredientRows(parsed.data.ingredients, index);
    let result: Awaited<ReturnType<RunDeps['save']>>;
    try {
      result = await deps.save(parsed.data, rows);
    } catch {
      result = { ok: false, message: 'save threw' };
    }
    if (!result.ok) {
      await fail(link.url, 'save-failed');
      continue;
    }
    if (imageUrl !== null && deps.attachImage) {
      try {
        await deps.attachImage(result.value, imageUrl);
      } catch {
        console.error('instagram recipe image failed');
      }
    }
    saved.add(link.url);
    report.imported.push({ url: link.url, id: result.value, title: parsed.data.title, from });
  }
  report.nextStart = position < links.length ? position : null;
  return report;
}
