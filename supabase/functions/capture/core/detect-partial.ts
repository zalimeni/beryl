// GENERATED from packages/core/src/recipe-import/detect-partial.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

import { walkGraph } from './find-recipe.ts';
import { htmlToText } from './html-text.ts';
import { hasType, own } from './json.ts';
import { readJsonLd } from './json-ld.ts';
import type { ExtractedRecipe, JsonObject } from './import-types.ts';

/** Why a page looks like a preview of a recipe, not the whole recipe. */
export type PartialSignal = 'not-free' | 'paywall-wording' | 'preview-marker';

export interface PartialReading {
  /** True when the page looks paywalled or preview-only. */
  partial: boolean;
  /** What gave it away, strongest first. Empty when `partial` is false. */
  signals: PartialSignal[];
}

/** Characters of page text searched for wording. Real recipe pages sit far below it. */
const MAX_TEXT_CHARS = 400_000;

/** A recipe with fewer steps than this counts as thin. */
const THIN_STEPS = 2;

// Wording that only a paywall uses. These count even when no recipe was read.
const PAYWALL_WORDING: readonly RegExp[] = [
  /\bpaid subscribers?\b/,
  /\bmembers[- ]only\b/,
  /\bsubscribers[- ]only\b/,
  /\bfor (?:paid )?(?:subscribers|members) only\b/,
  /\bsubscribe to (?:continue|keep|read|unlock|view|see|get)\b/,
  /\b(?:sign|log) in to (?:read|view|see|continue|unlock)\b/,
  /\bunlock (?:this|the|full|all|the rest)\b/,
  /\bbecome a (?:paid )?(?:member|subscriber)\b/,
  /\bsubscription required\b/,
];

// Looser wording. It counts only beside a recipe that has almost no steps,
// because it also appears in newsletter boxes and footers.
const LOOSE_WORDING: readonly RegExp[] = [
  /\bsubscri(?:be|bers?|ption)\b/,
  /\bunlock\b/,
  /\b(?:sign|log) in\b/,
  /\bmembers?\b/,
];

// A newsletter sign-up box is not a paywall.
const NEWSLETTER_BOX =
  /\b(?:subscribe|sign up)\b[^.]{0,40}\bnewsletter\b|\bnewsletter\b[^.]{0,40}\bsubscribe\b/g;

// A page that says outright that it is a preview.
const PREVIEW_MARKERS: readonly RegExp[] = [
  /\b(?:this is a|free|recipe|article|post) preview\b/,
  /\bpreview only\b/,
  /\bpreview of (?:this|the) (?:recipe|post|article)\b/,
  /\bthe rest of (?:this|the) (?:recipe|post|article) is\b/,
];

// "Continue reading" also sits on cards for other posts, so it counts only
// beside a recipe with almost no steps.
const SOFT_PREVIEW_MARKERS: readonly RegExp[] = [
  /\bcontinue reading\b/,
  /\bread (?:the )?(?:rest|full recipe)\b/,
];

const PAGE_TYPE = /(?:Page|Article|Posting|CreativeWork|Recipe|WebPageElement)$/;

/**
 * Whether a page shows only part of its recipe: a paywall or a preview. Pure.
 *
 * `html` is the page as fetched. `recipe` is what `extractRecipeFromHtml`
 * read from it, or null when it found no recipe. Signals, strongest first:
 *
 * 1. `not-free`: the page's schema.org data says `isAccessibleForFree` is
 *    false, on the recipe, the page, or a part of the page with a
 *    `cssSelector`.
 * 2. `paywall-wording`: subscribe or sign-in wording. With a recipe, it
 *    counts only when the recipe has fewer than two steps. With no recipe,
 *    only wording specific to paywalls counts, so a newsletter box on a page
 *    with no recipe is not called a paywall.
 * 3. `preview-marker`: the page says it is a preview. "Continue reading"
 *    counts only beside a recipe with fewer than two steps.
 *
 * A normal recipe with steps and no `isAccessibleForFree: false` is never
 * partial. Never throws.
 */
export function detectPartialRecipe(
  html: string,
  recipe: Pick<ExtractedRecipe, 'steps'> | null,
): PartialReading {
  const signals: PartialSignal[] = [];
  if (markedNotFree(html)) signals.push('not-free');

  const thin = recipe !== null && recipe.steps.length < THIN_STEPS;
  const text = visibleText(html);

  const wording =
    recipe === null ? PAYWALL_WORDING : thin ? [...PAYWALL_WORDING, ...LOOSE_WORDING] : [];
  if (matchesAny(text, wording)) signals.push('paywall-wording');

  const markers = thin ? [...PREVIEW_MARKERS, ...SOFT_PREVIEW_MARKERS] : PREVIEW_MARKERS;
  if (recipe !== null && matchesAny(text, markers)) signals.push('preview-marker');

  return { partial: signals.length > 0, signals };
}

function matchesAny(text: string, patterns: readonly RegExp[]): boolean {
  if (patterns.length === 0) return false;
  const lowered = text.toLowerCase().replace(NEWSLETTER_BOX, ' ');
  return patterns.some((pattern) => pattern.test(lowered));
}

/** True when a node says its content is not free. A string "false" counts too. */
function isNotFree(value: unknown): boolean {
  return value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'false');
}

function isPageNode(node: JsonObject): boolean {
  const raw = own(node, '@type');
  const types = Array.isArray(raw) ? raw : [raw];
  return (
    hasType(node, 'Recipe') ||
    own(node, 'cssSelector') !== undefined ||
    types.some((type) => typeof type === 'string' && PAGE_TYPE.test(type))
  );
}

function markedNotFree(html: string): boolean {
  const { nodes } = walkGraph(readJsonLd(html).values);
  return nodes.some((node) => isNotFree(own(node, 'isAccessibleForFree')) && isPageNode(node));
}

const SKIPPED_ELEMENTS = ['script', 'style', 'noscript', 'template'] as const;

/**
 * The page's text with script, style, and similar elements removed. A scan
 * with `indexOf`, so a page full of unclosed tags stays linear.
 */
function visibleText(html: string): string {
  let rest = html.slice(0, MAX_TEXT_CHARS);
  const lowered = () => rest.toLowerCase();
  for (const name of SKIPPED_ELEMENTS) {
    let kept = '';
    let from = 0;
    const lower = lowered();
    for (;;) {
      const open = findOpen(lower, name, from);
      if (open === -1) {
        kept += rest.slice(from);
        break;
      }
      kept += `${rest.slice(from, open)} `;
      const close = lower.indexOf(`</${name}`, open);
      if (close === -1) break;
      const end = lower.indexOf('>', close);
      if (end === -1) break;
      from = end + 1;
    }
    rest = kept;
  }
  return htmlToText(rest);
}

/** Index of the next `<name` that is a real open tag, or -1. */
function findOpen(lower: string, name: string, from: number): number {
  let index = lower.indexOf(`<${name}`, from);
  while (index !== -1) {
    const next = lower.charAt(index + name.length + 1);
    if (next === '' || /[\s/>]/.test(next)) return index;
    index = lower.indexOf(`<${name}`, index + 1);
  }
  return -1;
}
