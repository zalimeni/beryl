/** Trim the text, collapse runs of whitespace to one space, and lowercase it. */
export function normalizeText(input: string): string {
  return input.trim().replace(/\s+/g, ' ').toLowerCase();
}
