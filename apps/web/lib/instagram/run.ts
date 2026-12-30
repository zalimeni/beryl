// Import the posts of one Instagram collection. Pure apart from the injected
// dependencies, so it is tested with a mocked fetch and no database.
//
// The browser sends the post links it read from the export. The server does
// not trust them: each must be an instagram.com /p/ or /reel/ link, and the
// list is capped. Each page is fetched through the URL import's guarded
// fetch (SSRF checks, 8 s, 2 MB), one at a time with a pause between, and at
// most `postsPerRun` in one run. The caption is untrusted text: only the
// recipe read from it is kept, except on a failure: the caption (cut to 5000
// characters, as plain text) goes in the To fix item's `detail.caption`, so
// a person can read why the post failed.
//
// A caption that says the recipe is on a blog, with no ingredient list and
// exactly one link that is not an Instagram link, imports that page instead.
// The link goes through the URL import (same guard and limits). The recipe
// keeps the blog as its source and the post link in its notes. One link only:
// with two or more, we cannot tell which is the recipe, so the post fails.
//
// A post that is already saved is read again and replaces the saved recipe,
// with the same owner rules as the Paprika import (docs/recipes.md, "Re-importing
// replaces"): a recipe nobody has edited is replaced, an edited one (`needsAsk`)
// is left alone and listed for the review step, and a recipe that would not
// change is not written. The review step sends the chosen posts again with
// `replaceEdited` set. The server never replaces an edited recipe without it.

import {
  captionFromInstagramHtml,
  captionToRecipe,
  findCaptionLinks,
  instagramPostUrlVariants,
  plainTextToMarkdown,
  parseInstagramPostUrl,
  type CaptionRecipe,
  type CatalogIndex,
  type InstagramPostLink,
} from '@beryl/core';
import { isRunId } from '../import-log/ids';
import { captionForDetail } from './caption-detail';
import type { SourceInput } from '../recipe-sources/kinds';
import type { AttentionInput } from '../attention/validate';
import { buildIngredientRows, countFlagged, type RecipeIngredientRow } from '../recipes/build-rows';
import type { FetchResult } from '@beryl/core';
import type { ImportOutcome } from '../recipes/import/import-recipe';
import {
  mergeForReplace,
  needsAsk,
  wantsPicture,
  type ExistingRecipe,
} from '../recipes/import/replace';
import { DEFAULT_ROLE } from '../recipes/options';
import { parseRecipeForm, type RecipeFormValues, type RecipeInput } from '../recipes/validate';

export const INSTAGRAM_RUN_LIMITS = {
  /** Posts fetched in one run. The person runs it again for the rest. */
  postsPerRun: 50,
  /** Pause between two fetches, in milliseconds. */
  delayMs: 1000,
  /** Stop starting new fetches after this long, so the run ends inside the function limit. */
  timeBudgetMs: 45_000,
  /** Links accepted in one request. */
  links: 5000,
  /** Characters of the collection name kept for the report. */
  collectionName: 100,
} as const;

export interface RunRequest {
  links: InstagramPostLink[];
  /** Index of the first link to read. */
  start: number;
  /** True in the review step: every link here was chosen, so edited recipes may be replaced. */
  replaceEdited: boolean;
  /** The browser's id for this run, so its requests share one log entry. */
  runId?: string;
}

/** Check a request from the browser. Null when it is not usable. */
export function parseRunRequest(input: unknown): RunRequest | null {
  if (typeof input !== 'object' || input === null) return null;
  const { links, start, replaceEdited, runId } = input as {
    runId?: unknown;
    links?: unknown;
    start?: unknown;
    replaceEdited?: unknown;
  };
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
  if (replaceEdited !== undefined && typeof replaceEdited !== 'boolean') return null;
  if (runId !== undefined && !isRunId(runId)) return null;
  return { links: parsed, start, replaceEdited: replaceEdited === true, runId };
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
  | 'recipe-by-message'
  | 'several-links'
  | 'linked-page-failed'
  | 'linked-page-no-recipe'
  | 'invalid-recipe'
  | 'save-failed'
  | 'replace-failed';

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

/** An edited recipe whose post was read again and left alone, for the review step. */
export interface AskedPost {
  url: string;
  recipeId: string;
  /** The saved recipe's title. */
  title: string;
}

export interface RunReport {
  /** New recipes saved. */
  imported: ImportedPost[];
  /** Posts with no recipe, and not a failure. No To fix item. */
  noRecipe: string[];
  /** The posts in `noRecipe` that offer the recipe by comment or message only. */
  noRecipeByMessage: string[];
  /** Posts that failed and are in To fix. A saved post that could not be read again is not here. */
  failed: FailedPost[];
  /** Saved recipes that nobody edited, replaced from the post. */
  replaced: number;
  /** Saved recipes that already held what the post says, so nothing was written. */
  unchanged: number;
  /** Edited recipes left as they were. */
  kept: number;
  /** The edited recipes, for the review step. */
  asked: AskedPost[];
  /** Saved posts that could not be read this time. The recipes are as they were. No To fix item. */
  unread: FailedPost[];
  /** Posts that match more than one saved recipe, so none was changed. */
  skipped: number;
  /** Saved or replaced recipes with at least one ingredient line to check. */
  needCheck: number;
  /** Where the next run starts, or null when every post was reached. */
  nextStart: number | null;
  total: number;
}

export interface RunDeps {
  /** The saved recipes whose source address is one of `urls`. */
  findExisting(urls: readonly string[]): Promise<ExistingRecipe[]>;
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
  /** Replace a saved recipe with `save_recipe`, keeping its id. See `replaceRecipe`. */
  replace(
    id: string,
    input: RecipeInput,
    rows: readonly RecipeIngredientRow[],
  ): Promise<{ ok: true; value: string; unchanged?: boolean } | { ok: false; message: string }>;
  /**
   * Keep the picture a linked page showed, after the recipe is saved. Only
   * when the recipe has none. Best effort: a failure means no picture. Never throws.
   */
  attachImage?(recipeId: string, imageUrl: string): Promise<unknown>;
  /** True when an open To fix item already names this link. */
  hasOpenFailure(url: string): Promise<boolean>;
  /**
   * Add the caption to the open To fix item for this link, when that item has
   * none (it was made before captions were kept). Best effort: it never throws.
   */
  addCaptionToOpenFailure?(url: string, caption: string): Promise<void>;
  /**
   * Keep the post's caption and link as the recipe's source data, after the
   * recipe is saved or replaced. Best effort: it never throws.
   */
  saveSource?(recipeId: string, source: SourceInput): Promise<void>;
  recordFailure(item: AttentionInput): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

export type PostOutcome =
  | { kind: 'recipe'; recipe: CaptionRecipe; author: string | null; caption: string }
  | { kind: 'linked'; outcome: Extract<ImportOutcome, { ok: true }>; caption: string }
  | { kind: 'no-recipe'; byMessage?: boolean; caption: string }
  | { kind: 'failed'; reason: FailReason; caption?: string };

/** Import the one page a caption links to. Never throws. */
async function readLinkedPage(url: string, caption: string, deps: PostDeps): Promise<PostOutcome> {
  let outcome: ImportOutcome;
  try {
    outcome = await deps.importLinked(url);
  } catch {
    return { kind: 'failed', reason: 'linked-page-failed', caption };
  }
  if (outcome.ok) return { kind: 'linked', outcome, caption };
  return {
    kind: 'failed',
    reason: outcome.noRecipe ? 'linked-page-no-recipe' : 'linked-page-failed',
    caption,
  };
}

/** What reading one post needs. */
export type PostDeps = Pick<RunDeps, 'fetchPage' | 'importLinked'>;

/**
 * Fetch one post page and read its caption. Never throws. "Add from a link"
 * reads a post with this too.
 */
export async function readPost(link: InstagramPostLink, deps: PostDeps): Promise<PostOutcome> {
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
    return {
      kind: 'recipe',
      recipe: reading.recipe,
      author: caption.author,
      caption: caption.text,
    };
  }
  if (reading.kind === 'no-recipe') return { kind: 'no-recipe', caption: caption.text };
  // The post offers the recipe by comment or message: nothing to read or fix.
  if (reading.reason === 'recipe-by-message') {
    return { kind: 'no-recipe', byMessage: true, caption: caption.text };
  }
  const links = findCaptionLinks(caption.text);
  if (links.length === 0) return { kind: 'failed', reason: reading.reason, caption: caption.text };
  const [only] = links;
  if (links.length > 1 || only === undefined) {
    return { kind: 'failed', reason: 'several-links', caption: caption.text };
  }
  return readLinkedPage(only, caption.text, deps);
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
    notes: '',
    ingredients: recipe.ingredients.join('\n'),
    steps: recipe.steps.join('\n'),
    tags: '',
    courses: '',
    buyAs: '',
    excludeFromFixtures: '',
  };
}

const SUMMARIES: Partial<Record<FailReason, string>> = {
  'recipe-not-parsed': 'An Instagram post mentions a recipe, but we could not read one.',
  'several-links': 'An Instagram post links to several pages, so we could not pick the recipe.',
  'linked-page-failed': 'An Instagram post links to a page we could not read.',
  'linked-page-no-recipe': 'An Instagram post links to a page with no recipe we could read.',
};

/**
 * The To fix item for a post that failed. It holds the link, a code, and the
 * caption when the post gave one. The caption is untrusted: it is cut and
 * cleaned here, and shown only as plain text.
 */
export function instagramFailedItem(url: string, reason: string, caption?: string): AttentionInput {
  const text = caption === undefined ? '' : captionForDetail(caption);
  return {
    kind: 'import_failed',
    summary: SUMMARIES[reason as FailReason] ?? 'Import from an Instagram post did not finish.',
    detail: { url, reason, source: 'instagram', ...(text === '' ? {} : { caption: text }) },
  };
}

/** The one saved recipe among `found`, null when none, or 'many' when more than one. */
function onlyRecipe(found: readonly ExistingRecipe[]): ExistingRecipe | null | 'many' {
  const byId = new Map(found.map((recipe) => [recipe.id, recipe]));
  if (byId.size === 0) return null;
  if (byId.size > 1) return 'many';
  return [...byId.values()][0] ?? null;
}

/** Keep a post's caption and link as a saved recipe's source data. Never throws. */
async function keepSource(
  deps: RunDeps,
  recipeId: string,
  postUrl: string,
  caption: string,
): Promise<void> {
  if (deps.saveSource === undefined) return;
  try {
    await deps.saveSource(recipeId, {
      kind: 'instagram',
      url: postUrl,
      content: plainTextToMarkdown(caption).markdown,
    });
  } catch {
    console.error('keep instagram source failed');
  }
}

/** Import posts from `request.start`. One post failing never stops the others. */
export async function runInstagramImport(request: RunRequest, deps: RunDeps): Promise<RunReport> {
  const started = deps.now();
  const { links } = request;
  const report: RunReport = {
    imported: [],
    noRecipe: [],
    noRecipeByMessage: [],
    failed: [],
    replaced: 0,
    unchanged: 0,
    kept: 0,
    asked: [],
    unread: [],
    skipped: 0,
    needCheck: 0,
    nextStart: null,
    total: links.length,
  };
  let index: CatalogIndex | null = null;
  let fetchedCount = 0;

  // The saved recipes for the next window of posts, looked up together. A
  // run reads at most `postsPerRun` posts, so one window is one lookup.
  const savedByUrl = new Map<string, ExistingRecipe[]>();
  let loadedTo = request.start;
  const loadWindow = async (from: number): Promise<void> => {
    if (from < loadedTo) return;
    const window = links.slice(from, from + INSTAGRAM_RUN_LIMITS.postsPerRun);
    loadedTo = from + INSTAGRAM_RUN_LIMITS.postsPerRun;
    const found = await deps.findExisting(window.flatMap(instagramPostUrlVariants));
    for (const recipe of found) {
      if (recipe.sourceUrl === null) continue;
      savedByUrl.set(recipe.sourceUrl, [...(savedByUrl.get(recipe.sourceUrl) ?? []), recipe]);
    }
  };

  const fail = async (url: string, reason: FailReason, caption?: string): Promise<void> => {
    report.failed.push({ url, reason });
    try {
      if (!(await deps.hasOpenFailure(url))) {
        await deps.recordFailure(instagramFailedItem(url, reason, caption));
      } else if (caption !== undefined) {
        await deps.addCaptionToOpenFailure?.(url, captionForDetail(caption));
      }
    } catch {
      console.error('record instagram failure failed');
    }
  };

  let position = request.start;
  for (; position < links.length; position += 1) {
    const link = links[position];
    if (link === undefined) break;
    if (fetchedCount >= INSTAGRAM_RUN_LIMITS.postsPerRun) break;
    if (deps.now() - started > INSTAGRAM_RUN_LIMITS.timeBudgetMs) break;
    await loadWindow(position);
    if (fetchedCount > 0) await deps.sleep(INSTAGRAM_RUN_LIMITS.delayMs);
    fetchedCount += 1;

    // A saved post is read again, so fixes to the import reach it.
    let saved = onlyRecipe(
      instagramPostUrlVariants(link).flatMap((variant) => savedByUrl.get(variant) ?? []),
    );
    if (saved === 'many') {
      report.skipped += 1;
      continue;
    }

    const outcome = await readPost(link, deps);
    if (outcome.kind === 'no-recipe') {
      report.noRecipe.push(link.url);
      if (outcome.byMessage === true) report.noRecipeByMessage.push(link.url);
      continue;
    }
    if (outcome.kind === 'failed') {
      // A saved recipe stays as it is, and is not a To fix item.
      if (saved !== null) report.unread.push({ url: link.url, reason: outcome.reason });
      else await fail(link.url, outcome.reason, outcome.caption);
      continue;
    }
    let from: ImportedPost['from'] = 'caption';
    let values: RecipeFormValues;
    let imageUrl: string | null = null;
    if (outcome.kind === 'linked') {
      from = 'linked-page';
      // The page may be saved already, from URL import or an earlier run.
      if (saved === null) {
        let found: ExistingRecipe[];
        try {
          found = await deps.findExisting(outcome.outcome.lookupUrls);
        } catch {
          await fail(link.url, 'save-failed', outcome.caption);
          continue;
        }
        saved = onlyRecipe(found);
        if (saved === 'many') {
          report.skipped += 1;
          continue;
        }
      }
      values = linkedFormValues(outcome.outcome.values, link.url);
      imageUrl = outcome.outcome.imageUrl;
    } else {
      values = captionFormValues(outcome.recipe, link.url, outcome.author);
    }

    // An edited recipe is left alone unless the person chose to replace it.
    if (saved !== null && needsAsk(saved) && !request.replaceEdited) {
      report.kept += 1;
      report.asked.push({ url: link.url, recipeId: saved.id, title: saved.title });
      continue;
    }

    const parsed = parseRecipeForm(values);
    if (!parsed.ok) {
      if (saved !== null) report.unread.push({ url: link.url, reason: 'invalid-recipe' });
      else await fail(link.url, 'invalid-recipe', outcome.caption);
      continue;
    }
    index ??= await deps.loadIndex();
    const rows = buildIngredientRows(parsed.data.ingredients, index);
    // The saved posts were looked up for the whole window, which may be most
    // of a minute ago. Look once more just before a new recipe is saved, so a
    // call that overlaps this one does not save the post twice.
    if (saved === null) {
      const urls = [
        ...instagramPostUrlVariants(link),
        ...(outcome.kind === 'linked' ? outcome.outcome.lookupUrls : []),
      ];
      try {
        saved = onlyRecipe(await deps.findExisting(urls));
      } catch {
        await fail(link.url, 'save-failed', outcome.caption);
        continue;
      }
      if (saved === 'many') {
        report.skipped += 1;
        continue;
      }
      if (saved !== null) {
        if (needsAsk(saved) && !request.replaceEdited) {
          report.kept += 1;
          report.asked.push({ url: link.url, recipeId: saved.id, title: saved.title });
          continue;
        }
      }
    }
    let result: Awaited<ReturnType<RunDeps['save']>> & { unchanged?: boolean };
    try {
      result =
        saved === null
          ? await deps.save(parsed.data, rows)
          : await deps.replace(saved.id, mergeForReplace(saved, parsed.data), rows);
    } catch {
      result = { ok: false, message: 'save threw' };
    }
    if (!result.ok) {
      if (saved === null) await fail(link.url, 'save-failed', outcome.caption);
      else await fail(link.url, 'replace-failed', outcome.caption);
      continue;
    }
    if (!result.unchanged && countFlagged(rows) > 0) report.needCheck += 1;
    await keepSource(deps, result.value, link.url, outcome.caption);
    // A picture is wanted for a new recipe, and for a saved one that has none.
    if (imageUrl !== null && deps.attachImage && (saved === null || wantsPicture(saved))) {
      try {
        await deps.attachImage(result.value, imageUrl);
      } catch {
        console.error('instagram recipe image failed');
      }
    }
    if (saved === null) {
      report.imported.push({ url: link.url, id: result.value, title: parsed.data.title, from });
    } else if (result.unchanged) {
      report.unchanged += 1;
    } else {
      report.replaced += 1;
    }
  }
  report.nextStart = position < links.length ? position : null;
  return report;
}
