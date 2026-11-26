// The readable source of a Paprika recipe: its export fields as minimal
// Markdown. Pure. No photo data is read here: the browser keeps only the
// fields below (see `PaprikaFields`). Every value is untrusted text and goes
// through `plainTextToMarkdown`, which escapes it.

import {
  capMarkdown,
  plainTextToMarkdown,
  READER_VIEW_MAX_CHARS,
  type PaprikaFields,
  type PaprikaValue,
} from '@beryl/core';

const text = (value: PaprikaValue): string => (value === null ? '' : String(value)).trim();
const one = (value: PaprikaValue): string =>
  plainTextToMarkdown(text(value).replace(/\s+/g, ' ')).markdown;

/** Facts that Paprika keeps in one short field each. */
const FACTS: readonly [label: string, field: keyof PaprikaFields][] = [
  ['Source', 'source'],
  ['Source address', 'source_url'],
  ['Servings', 'servings'],
  ['Prep time', 'prep_time'],
  ['Cook time', 'cook_time'],
  ['Total time', 'total_time'],
];

const SECTIONS: readonly [heading: string, field: keyof PaprikaFields][] = [
  ['Description', 'description'],
  ['Ingredients', 'ingredients'],
  ['Directions', 'directions'],
  ['Notes', 'notes'],
];

/** The recipe's export fields as readable Markdown, cut at the limit. */
export function paprikaSourceText(fields: PaprikaFields): string {
  const lines: string[] = [];
  const name = one(fields.name);
  if (name !== '') lines.push(`# ${name}`, '');

  for (const [label, field] of FACTS) {
    const value = one(fields[field] as PaprikaValue);
    if (value !== '') lines.push(`${label}: ${value}`);
  }
  const categories = (fields.categories ?? []).map((c) => one(c)).filter((c) => c !== '');
  if (categories.length > 0) lines.push(`Categories: ${categories.join(', ')}`);
  lines.push('');

  for (const [heading, field] of SECTIONS) {
    const body = text(fields[field] as PaprikaValue);
    if (body === '') continue;
    lines.push(`## ${heading}`, '', plainTextToMarkdown(body).markdown, '');
  }
  return capMarkdown(lines.join('\n'), READER_VIEW_MAX_CHARS).markdown;
}
