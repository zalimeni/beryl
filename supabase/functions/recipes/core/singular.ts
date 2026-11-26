// GENERATED from packages/core/src/ingredients/singular.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * A small, safe singular rule for ingredient words. It only handles plain
 * English endings. Words that end in "s" but are not plural, and plurals we
 * do not want to touch, are listed in `KEEP_AS_IS`.
 */

/** Words left unchanged. Most end in "s" but are not plain plurals. */
const KEEP_AS_IS: ReadonlySet<string> = new Set([
  'asparagus',
  'brussels',
  'chives',
  'citrus',
  'cookies',
  'couscous',
  'greens',
  'grits',
  'hummus',
  'molasses',
  'oats',
  'swiss',
  'brownies',
  'smoothies',
  'veggies',
]);

/** Irregular plurals, each mapped to its singular form. */
const IRREGULAR: Readonly<Record<string, string>> = {
  leaves: 'leaf',
  loaves: 'loaf',
  halves: 'half',
  knives: 'knife',
  mice: 'mouse',
};

/** Singular form of one lowercase word. Returns the word unchanged when unsure. */
export function singularize(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3 || KEEP_AS_IS.has(w)) return w;
  const irregular = IRREGULAR[w];
  if (irregular) return irregular;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(?:[^aeiou]o|ch|sh|x|z|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Singularize the last word of a phrase. Other words stay as they are. */
export function singularizePhrase(phrase: string): string {
  const words = phrase.trim().split(/\s+/);
  const last = words.pop();
  if (last === undefined || last === '') return '';
  return [...words, singularize(last)].join(' ');
}
