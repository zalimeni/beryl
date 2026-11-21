// GENERATED from packages/core/src/recipe-import/extract.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { activeMinutesFrom } from './duration.ts';
import { findRecipeNodes, resolveRef, walkGraph, type IdIndex } from './find-recipe.ts';
import { htmlToText, textOf } from './html-text.ts';
import { hasType, isObject, own } from './json.ts';
import { readJsonLd } from './json-ld.ts';
import { LIMITS, truncateText } from './limits.ts';
import { flattenInstructions, ingredientLines } from './lines.ts';
import { parseServings } from './servings.ts';
import type { ExtractedRecipe, JsonObject } from './import-types.ts';

/**
 * Read a recipe from a page's embedded schema.org data (JSON-LD).
 *
 * The page is untrusted. Text is plain text only: tags are stripped, hidden
 * and direction-changing characters are removed, and every field has a size
 * limit. A limit that cuts or drops data adds a warning. See `limits.ts`.
 *
 * `pageUrl` is the address the page was fetched from. It is the fallback
 * source address, and it is used to read relative addresses and to name the
 * source when the page does not.
 *
 * Returns null when the page has no Recipe node with a title and at least one
 * ingredient. If several Recipe nodes exist, the first one that qualifies wins.
 * Never throws.
 */
export function extractRecipeFromHtml(html: string, pageUrl: string): ExtractedRecipe | null {
  const { values: roots, skipped } = readJsonLd(html);
  const graph = walkGraph(roots);

  for (const node of findRecipeNodes(roots, graph.index)) {
    const title = textOf(own(node, 'name'));
    const ingredients = ingredientLines(node);
    if (title === '' || ingredients.items.length === 0) continue;
    const recipe = buildRecipe(node, title, ingredients, graph.nodes, graph.index, pageUrl);
    if (skipped) {
      recipe.warnings.push('Some data on the page was too large or too deep and was skipped.');
    }
    return recipe;
  }
  return null;
}

function buildRecipe(
  node: JsonObject,
  fullTitle: string,
  ingredients: ReturnType<typeof ingredientLines>,
  nodes: readonly JsonObject[],
  index: IdIndex,
  pageUrl: string,
): ExtractedRecipe {
  const warnings: string[] = [];

  const title = truncateText(fullTitle, LIMITS.title);
  if (title.cut) warnings.push(`The title was shortened to ${LIMITS.title} characters.`);

  const steps = flattenInstructions(own(node, 'recipeInstructions'));
  if (steps.items.length === 0) warnings.push('No steps found.');

  const yieldValue = own(node, 'recipeYield');
  const servings = parseServings(yieldValue);
  if (servings === null) {
    warnings.push(
      yieldValue === undefined
        ? 'No servings found.'
        : 'The servings on the page could not be read.',
    );
  }

  const times = activeMinutesFrom({
    prep: own(node, 'prepTime'),
    cook: own(node, 'cookTime'),
    total: own(node, 'totalTime'),
  });
  warnings.push(...times.warnings);

  if (ingredients.shortened) {
    warnings.push(`Some ingredient lines were shortened to ${LIMITS.ingredientLine} characters.`);
  }
  if (ingredients.dropped) {
    warnings.push(`Only the first ${LIMITS.ingredientLines} ingredient lines were kept.`);
  }
  if (steps.shortened) warnings.push(`Some steps were shortened to ${LIMITS.step} characters.`);
  if (steps.dropped) warnings.push(`Only the first ${LIMITS.steps} steps were kept.`);

  const name = sourceName(node, nodes, index) ?? hostOf(pageUrl);
  const sourceNameCut = name === null ? null : truncateText(name, LIMITS.sourceName);
  if (sourceNameCut?.cut) {
    warnings.push(`The source name was shortened to ${LIMITS.sourceName} characters.`);
  }
  const author = nameOf(own(node, 'author'), index);
  const authorCut = author === null ? null : truncateText(author, LIMITS.sourceName);
  if (authorCut?.cut) {
    warnings.push(`The author name was shortened to ${LIMITS.sourceName} characters.`);
  }

  const address = canonicalUrl(node, index, pageUrl);
  if (address.tooLong) {
    warnings.push('The address given on the page was too long. The fetched address is used.');
  }

  return {
    title: title.text,
    sourceName: sourceNameCut?.text ?? null,
    sourceUrl: address.url,
    author: authorCut?.text ?? null,
    servings,
    activeMinutes: times.activeMinutes,
    ingredients: ingredients.items,
    steps: steps.items,
    warnings,
  };
}

/** A name from a string, an object with `name`, or a list of them (the first). */
function nameOf(value: unknown, index: IdIndex): string | null {
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) {
      const name = nameOf(item, index);
      if (name !== null) return name;
    }
    return null;
  }
  const resolved = resolveRef(value, index);
  const text = isObject(resolved) ? textOf(own(resolved, 'name')) : textOf(resolved);
  return text === '' ? null : text;
}

/** The publisher's name, else the name of the site the page belongs to. */
function sourceName(node: JsonObject, nodes: readonly JsonObject[], index: IdIndex): string | null {
  const publisher = nameOf(own(node, 'publisher'), index);
  if (publisher !== null) return publisher;
  for (const candidate of nodes) {
    if (hasType(candidate, 'WebSite')) {
      const name = nameOf(candidate, index);
      if (name !== null) return name;
    }
  }
  return null;
}

function hostOf(pageUrl: string): string | null {
  try {
    const host = new URL(pageUrl).hostname.replace(/^www\./, '');
    return host === '' ? null : host;
  } catch {
    return null;
  }
}

interface Address {
  url: string | null;
  /** The page gave an address, but it was over the length limit. */
  tooLong: boolean;
}

/**
 * The address of the page itself: `url`, else `mainEntityOfPage`, else the
 * fetched address. Only http and https addresses count, so nothing like
 * `javascript:` is ever stored as a source.
 */
function canonicalUrl(node: JsonObject, index: IdIndex, pageUrl: string): Address {
  const page = resolveRef(own(node, 'mainEntityOfPage'), index);
  const candidates = [
    own(node, 'url'),
    typeof page === 'string'
      ? page
      : isObject(page)
        ? (own(page, '@id') ?? own(page, 'url'))
        : undefined,
  ];
  let tooLong = false;
  for (const candidate of candidates) {
    const resolved = webAddress(candidate, pageUrl);
    if (resolved === null) continue;
    if (resolved.length <= LIMITS.sourceUrl) return { url: resolved, tooLong };
    tooLong = true;
  }
  const fallback = webAddress(pageUrl, pageUrl);
  return {
    url: fallback !== null && fallback.length <= LIMITS.sourceUrl ? fallback : null,
    tooLong,
  };
}

/** An http or https address with no fragment, or null. Relative ones are resolved. */
function webAddress(value: unknown, base: string): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(htmlToText(value), base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
