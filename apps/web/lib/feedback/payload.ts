// The data sent with an import report. Pure: the server fills it from the
// database (see import-payload.ts), and this file only shapes it and keeps it
// under the size limit. The browser never sends any of it.

import type { Json } from '../supabase/database.types';

/** The database refuses a payload over 200000 characters as text. Stay well under. */
export const PAYLOAD_MAX = 150_000;

export interface PayloadLine {
  position: number;
  section: string | null;
  original_text: string;
  quantity: number | null;
  quantity_max: number | null;
  unit: string | null;
  item: string | null;
  note: string | null;
  ingredient: string | null;
  needs_review: boolean;
  flag_only_unmatched: boolean;
  fixed_at: string | null;
}

export interface PayloadCorrection {
  kind: string;
  original_text: string;
  parser_version: string;
  parsed: Json;
  corrected: Json | null;
  flag_reasons: string[];
  created_at: string;
}

export interface PayloadFailure {
  recipe_id: string | null;
  summary: string;
  detail: Json;
  created_at: string;
  resolved_at: string | null;
}

export interface ImportPayload {
  version: 1;
  kind: 'import_problem' | 'import_fixes';
  parser_version: string;
  recipe: { id: string; title: string } | null;
  source: {
    kind: string;
    url: string | null;
    captured_at: string;
    content: string;
  } | null;
  lines: PayloadLine[];
  corrections: PayloadCorrection[];
  failures: PayloadFailure[];
  /** True when something was cut to fit the size limit. */
  truncated: boolean;
}

const size = (payload: ImportPayload): number => JSON.stringify(payload).length;

/**
 * Cut the payload until it fits: first the source text, then the lists. A cut
 * sets `truncated`. The original is not changed.
 */
export function fitPayload(payload: ImportPayload, max = PAYLOAD_MAX): ImportPayload {
  let current = payload;
  const cut = (changes: Partial<ImportPayload>) => {
    current = { ...current, ...changes, truncated: true };
  };
  while (size(current) > max) {
    const content = current.source?.content ?? '';
    if (current.source !== null && content.length > 2000) {
      const keep = Math.max(2000, Math.floor(content.length / 2));
      cut({ source: { ...current.source, content: content.slice(0, keep) } });
    } else if (current.corrections.length > 20) {
      cut({
        corrections: current.corrections.slice(0, Math.floor(current.corrections.length / 2)),
      });
    } else if (current.lines.length > 20) {
      cut({ lines: current.lines.slice(0, Math.floor(current.lines.length / 2)) });
    } else if (current.failures.length > 5) {
      cut({ failures: current.failures.slice(0, 5) });
    } else {
      // Nothing left that can be halved; drop the heavy parts.
      cut({ source: null, corrections: [], failures: [], lines: current.lines.slice(0, 5) });
      break;
    }
  }
  return current;
}

/** The payload as plain text, for the triage list. Shown in a `<pre>`, never as markup. */
export function payloadText(payload: Json): string {
  return JSON.stringify(payload, null, 2);
}
