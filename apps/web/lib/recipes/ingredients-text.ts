// Turn stored ingredient lines back into editable text, and group them for
// display. Pure.

import { parseIngredientLine } from '@beryl/core';

/** The fields of a stored line that these helpers need. */
export interface StoredLine {
  position: number;
  section: string | null;
  original_text: string;
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** True when `header` parses back to exactly `section`. */
function headerReadsAs(header: string, section: string): boolean {
  const parsed = parseIngredientLine(header);
  return parsed.isSectionHeader && parsed.section === section;
}

/**
 * The header line that starts a section. Stored sections are lowercase
 * ("sauce"), so the first choice is "Sauce:". Each choice is checked against
 * the parser, so the text always reads back as the same section.
 */
export function sectionHeaderLine(section: string): string {
  const candidates = [`${capitalize(section)}:`, `For the ${section}:`];
  return candidates.find((candidate) => headerReadsAs(candidate, section)) ?? candidates[0]!;
}

/**
 * Rebuild the ingredients textarea from stored lines. Each line is its
 * original text. A header line is added wherever the section changes, so
 * parsing the text again gives the same sections. Nothing is lost.
 */
export function ingredientsToText(lines: readonly StoredLine[]): string {
  const ordered = [...lines].sort((a, b) => a.position - b.position);
  const out: string[] = [];
  let current: string | null = null;
  for (const line of ordered) {
    if (line.section !== current) {
      // "Ingredients:" is the parser's way to end a section.
      out.push(line.section === null ? 'Ingredients:' : sectionHeaderLine(line.section));
      current = line.section;
    }
    out.push(line.original_text);
  }
  return out.join('\n');
}

export interface SectionGroup<T> {
  /** Null for lines that sit under no section. */
  section: string | null;
  lines: T[];
}

/** Group lines by section, in position order. Only neighbours share a group. */
export function groupBySection<T extends StoredLine>(lines: readonly T[]): SectionGroup<T>[] {
  const groups: SectionGroup<T>[] = [];
  for (const line of [...lines].sort((a, b) => a.position - b.position)) {
    const last = groups[groups.length - 1];
    if (last && last.section === line.section) {
      last.lines.push(line);
    } else {
      groups.push({ section: line.section, lines: [line] });
    }
  }
  return groups;
}
