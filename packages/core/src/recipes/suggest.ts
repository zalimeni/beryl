// Autocomplete for the recipe search. Pure. The web app builds a small
// vocabulary once from the recipes the list shows, and ranks it on each key.

/** What a suggestion stands for. A word completes the search text. A tag or a course sets a filter. */
export type SuggestionKind = 'word' | 'tag' | 'course';

export interface VocabularyEntry {
  readonly text: string;
  readonly kind: SuggestionKind;
  /** How many recipes it appears in. */
  readonly count: number;
}

/** The parts of one recipe that suggestions come from. */
export interface SuggestionSource {
  readonly title: string;
  readonly tags: readonly string[];
  readonly courses: readonly string[];
  /** Canonical ingredient names of its lines. */
  readonly ingredients: readonly string[];
}

/** The fewest typed letters before anything is suggested. */
export const MIN_SUGGEST_LENGTH = 2;
/** The most suggestions offered at once. */
export const MAX_SUGGESTIONS = 6;
/** Words shorter than this are not suggested. */
const MIN_WORD_LENGTH = 3;

const STOP_WORDS: ReadonlySet<string> = new Set([
  'and',
  'the',
  'with',
  'for',
  'from',
  'your',
  'our',
  'style',
  'easy',
  'best',
]);

/** The suggestable words of a phrase: lowercase letters only, no stop words. */
export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/\p{L}+/gu) ?? []).filter(
    (word) => word.length >= MIN_WORD_LENGTH && !STOP_WORDS.has(word),
  );
}

/**
 * The vocabulary for a set of recipes: words from titles and ingredient
 * names, tags, and courses. Each entry counts the recipes it is in, once
 * per recipe. Ordered by count, then text, so the result is stable.
 */
export function buildVocabulary(recipes: readonly SuggestionSource[]): VocabularyEntry[] {
  const counts = new Map<string, { text: string; kind: SuggestionKind; count: number }>();
  const add = (kind: SuggestionKind, texts: Iterable<string>) => {
    for (const text of new Set(texts)) {
      const key = `${kind}:${text}`;
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { text, kind, count: 1 });
    }
  };
  for (const recipe of recipes) {
    add('word', [...wordsOf(recipe.title), ...recipe.ingredients.flatMap(wordsOf)]);
    add(
      'tag',
      recipe.tags.map((tag) => tag.trim().toLowerCase()).filter((tag) => tag !== ''),
    );
    add('course', recipe.courses);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}

/** The word being typed: the text after the last space, lowercase. Empty when the text ends in a space. */
export function currentWord(q: string): string {
  return (/(\S*)$/.exec(q)?.[1] ?? '').toLowerCase();
}

/** How well `text` matches the typed `prefix`: 0 starts with it, 1 has a word that does, null no match. */
function matchRank(text: string, prefix: string): 0 | 1 | null {
  if (text.startsWith(prefix)) return 0;
  return text.split(/[\s-]+/).some((part) => part.startsWith(prefix)) ? 1 : null;
}

const KIND_ORDER: Readonly<Record<SuggestionKind, number>> = { word: 0, tag: 1, course: 2 };

/**
 * The suggestions for the text typed so far, from `vocabulary`. They match
 * the word being typed. Text that starts with it comes before text with a
 * later word that does; then words, tags, and courses; then the commoner
 * first. A word that is already complete is not offered again. Nothing is
 * suggested for fewer than MIN_SUGGEST_LENGTH letters.
 */
export function rankSuggestions(
  vocabulary: readonly VocabularyEntry[],
  q: string,
  limit: number = MAX_SUGGESTIONS,
): VocabularyEntry[] {
  const prefix = currentWord(q);
  if (prefix.length < MIN_SUGGEST_LENGTH) return [];
  const ranked: { entry: VocabularyEntry; rank: number }[] = [];
  for (const entry of vocabulary) {
    if (entry.kind === 'word' && entry.text === prefix) continue;
    const rank = matchRank(entry.text, prefix);
    if (rank !== null) ranked.push({ entry, rank });
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind] ||
      b.entry.count - a.entry.count ||
      a.entry.text.localeCompare(b.entry.text),
  );
  return ranked.slice(0, limit).map(({ entry }) => entry);
}

/** The search text with the word being typed replaced by a chosen word, and a space after it. */
export function completeWord(q: string, word: string): string {
  return `${q.slice(0, q.length - (/\S*$/.exec(q)?.[0].length ?? 0))}${word} `;
}

/** The search text with the word being typed taken out, for a suggestion that sets a filter. */
export function withoutCurrentWord(q: string): string {
  return q.replace(/\S*$/, '').trim();
}
