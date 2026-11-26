// Fuzzy search over catalog names and their other wordings. Pure.

/** One catalog entry, as the cleanup page searches it. */
export interface SearchEntry {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
}

export interface SearchHit {
  readonly id: string;
  /** 0 to 100. Higher is a closer match. */
  readonly score: number;
  /** The name or alias that matched best. */
  readonly matched: string;
}

const norm = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Edit distance with adjacent swaps counted as one edit. */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2]![j - 2]! + 1);
      }
      d[i]![j] = best;
    }
  }
  return d[a.length]![b.length]!;
}

/** How many typos a word of this length may have. Short words get none. */
const allowedTypos = (length: number): number => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/** Score one query word against one word of a candidate. 0 means no match. */
function wordScore(token: string, word: string): number {
  if (word === token) return 100;
  if (word.startsWith(token)) return 80;
  if (word.includes(token)) return 60;
  const typos = allowedTypos(token.length);
  if (typos === 0) return 0;
  const prefix = word.slice(0, token.length);
  const distance = Math.min(editDistance(token, word), editDistance(token, prefix));
  return distance <= typos ? 50 - 10 * distance : 0;
}

/** Score the query against one text (a name or an alias). 0 means no match. */
function textScore(tokens: readonly string[], text: string): number {
  const words = norm(text).split(' ').filter(Boolean);
  if (words.length === 0) return 0;
  let total = 0;
  for (const token of tokens) {
    const best = Math.max(...words.map((word) => wordScore(token, word)));
    if (best === 0) return 0;
    total += best;
  }
  const average = total / tokens.length;
  // A whole-text match beats the same words inside a longer text.
  return norm(text) === tokens.join(' ') ? 100 : Math.min(99, average) - words.length * 0.1;
}

/**
 * Entries whose name or any alias matches the query, best first. Every word
 * of the query has to match some word of the text: exactly, as a start, as a
 * part, or within a typo or two. Ties go to the shorter name, then A to Z.
 * A blank query matches nothing; the caller lists everything instead.
 */
export function searchCatalog(entries: readonly SearchEntry[], query: string): SearchHit[] {
  const tokens = norm(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [];
  const hits: (SearchHit & { name: string })[] = [];
  for (const entry of entries) {
    let best: { score: number; matched: string } | null = null;
    for (const text of [entry.name, ...entry.aliases]) {
      const score = textScore(tokens, text);
      if (score > 0 && (best === null || score > best.score)) best = { score, matched: text };
    }
    if (best !== null) hits.push({ id: entry.id, name: entry.name, ...best });
  }
  hits.sort(
    (a, b) =>
      b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name, 'en'),
  );
  return hits.map(({ id, score, matched }) => ({ id, score, matched }));
}
