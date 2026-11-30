// The rule for "Re-read titles" on the Instagram import page (#508). Pure.
//
// A recipe's title is changed only when all of these hold:
//
//   1. nobody has reviewed the recipe (`reviewedAt` is null),
//   2. the old reader (`oldCaptionTitle`, frozen) gives its stored caption
//      exactly the title the recipe has now, so a person never typed it,
//   3. the new reader finds a recipe in the caption and gives a different,
//      non-empty title.
//
// The stored caption is minimal Markdown (`plainTextToMarkdown`), which put a
// backslash before `\`, `*`, and a leading `- `, `+ `, `# `, or `1. `. Those
// are taken out again before either reader looks at it. The caption is
// untrusted text: it is only read for a title, never shown or run.

import { captionToRecipe, type CaptionReading } from '@beryl/core';
import { oldCaptionTitle } from './old-title';

export interface RetitleRow {
  id: string;
  /** The recipe's title now. */
  title: string;
  /** Null until a person reviews the recipe. */
  reviewedAt: string | null;
  /** The stored caption, as `recipe_sources.content`. */
  content: string;
}

export interface Retitle {
  id: string;
  /** The title the recipe has now, so the write can check nothing changed since. */
  from: string;
  to: string;
}

/** Undo the Markdown escapes `plainTextToMarkdown` adds. */
export function unescapeCaption(content: string): string {
  return content.replace(/\\([\\*\-+#]|\d+[.)])/g, '$1');
}

/** The caption reader. A parameter so tests can fix what the new reader says. */
export type ReadCaption = (caption: string) => CaptionReading;

/** The new title for one recipe, or null to leave it alone. */
export function retitleFor(row: RetitleRow, read: ReadCaption = captionToRecipe): Retitle | null {
  if (row.reviewedAt !== null) return null;
  const caption = unescapeCaption(row.content);
  if (oldCaptionTitle(caption) !== row.title) return null;
  const reading = read(caption);
  if (reading.kind !== 'recipe') return null;
  const to = reading.recipe.title;
  if (to.trim() === '' || to === row.title) return null;
  return { id: row.id, from: row.title, to };
}

/** The changes for a list of recipes. */
export function selectRetitles(
  rows: readonly RetitleRow[],
  read: ReadCaption = captionToRecipe,
): Retitle[] {
  return rows.flatMap((row) => retitleFor(row, read) ?? []);
}

/** "Changed N titles." The count is the number written, so one is "1 title". */
export function retitleResultText(changed: number, capped = false): string {
  const text = `Changed ${changed} ${changed === 1 ? 'title' : 'titles'}.`;
  return capped ? `${text} Press again for the rest.` : text;
}
