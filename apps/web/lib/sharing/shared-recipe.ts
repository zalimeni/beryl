// The shape of a shared recipe, and how the page reads it. Pure.
//
// The database returns jsonb. It is read here field by field, so a field the
// page does not expect is dropped and a wrong type becomes an empty value.
// All text is shown as plain text.

import { formatMinutes, isWebAddress, sourceLabel } from '../recipes/format';

export interface SharedRecipe {
  readonly title: string;
  readonly sourceName: string | null;
  readonly sourceUrl: string | null;
  readonly servings: number | null;
  readonly activeMinutes: number | null;
  readonly unattendedMinutes: number | null;
  readonly tags: readonly string[];
  readonly steps: readonly string[];
  readonly notes: string | null;
  readonly ingredients: readonly { readonly section: string | null; readonly text: string }[];
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** Read the database's answer. Null when it is not a recipe with a title. */
export function parseSharedRecipe(raw: unknown): SharedRecipe | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const title = text(row.title);
  if (title === null) return null;
  const ingredients = Array.isArray(row.ingredients)
    ? row.ingredients.flatMap((item: unknown) => {
        if (typeof item !== 'object' || item === null) return [];
        const line = item as Record<string, unknown>;
        const lineText = text(line.text);
        return lineText === null ? [] : [{ section: text(line.section), text: lineText }];
      })
    : [];
  return {
    title,
    sourceName: text(row.source_name),
    sourceUrl: text(row.source_url),
    servings: count(row.servings),
    activeMinutes: count(row.active_minutes),
    unattendedMinutes: count(row.unattended_minutes),
    tags: strings(row.tags),
    steps: strings(row.steps),
    notes: text(row.notes),
    ingredients,
  };
}

/** The muted line under the title, such as "Serves 4 · 15 min prep · 25 min cook". */
export function sharedSummary(recipe: SharedRecipe): string {
  const parts: string[] = [];
  if (recipe.servings !== null) parts.push(`Serves ${recipe.servings}`);
  if (recipe.activeMinutes !== null) parts.push(`${formatMinutes(recipe.activeMinutes)} prep`);
  if (recipe.unattendedMinutes !== null) {
    parts.push(`${formatMinutes(recipe.unattendedMinutes)} cook`);
  }
  return parts.join(' · ');
}

/** The source as the page shows it: a label, and a link only for a web address. */
export function sharedSource(recipe: SharedRecipe): { label: string; href: string | null } | null {
  const label = sourceLabel(recipe.sourceName, recipe.sourceUrl);
  if (label === null) return null;
  const href =
    recipe.sourceUrl !== null && isWebAddress(recipe.sourceUrl) ? recipe.sourceUrl : null;
  return { label, href };
}

/** Ingredient lines grouped by section, neighbours only, in order. */
export function groupSharedIngredients(
  lines: SharedRecipe['ingredients'],
): { section: string | null; lines: string[] }[] {
  const groups: { section: string | null; lines: string[] }[] = [];
  for (const line of lines) {
    const last = groups[groups.length - 1];
    if (last && last.section === line.section) last.lines.push(line.text);
    else groups.push({ section: line.section, lines: [line.text] });
  }
  return groups;
}
