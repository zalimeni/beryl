import type { FeedbackRow } from './feedback';
import type { RawRow } from './rows';

// Hand-written rows for the tests. Every line here is invented.

export interface RowSpec {
  text: string;
  kind?: string;
  parsed?: Record<string, unknown>;
  corrected?: Record<string, unknown> | null;
  version?: string;
  reasons?: string[];
  on?: string;
}

export const reading = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  quantity: 2,
  quantityMax: null,
  unit: 'cup',
  item: 'flour',
  note: null,
  packageSize: null,
  flagReasons: [],
  ...over,
});

export function raw(spec: RowSpec): RawRow {
  const kind = spec.kind ?? 'confirmed_right';
  const corrected =
    spec.corrected !== undefined
      ? spec.corrected
      : kind === 'reported_wrong' || kind === 'line_edited'
        ? null
        : { quantity: 2, quantityMax: null, unit: 'cup', note: null, ingredient: 'flour' };
  return {
    original_text: spec.text,
    parsed: JSON.stringify(spec.parsed ?? reading()),
    corrected: corrected === null ? null : JSON.stringify(corrected),
    kind,
    parser_version: spec.version ?? '4',
    flag_reasons: JSON.stringify(spec.reasons ?? []),
    created_on: spec.on ?? '2026-11-10',
  };
}

/** One shared-fix row of the export view. The line is invented. */
export const shared = (text: string, over: Partial<FeedbackRow> = {}): FeedbackRow => ({
  original_text: text,
  parsed: JSON.stringify(reading({ unit: 'tbsp', item: 'invented sauce' })),
  corrected: JSON.stringify({ quantity: 4, quantityMax: null, unit: 'tbsp', note: null }),
  kind: 'fixed_reading',
  parser_version: '9',
  flag_reasons: JSON.stringify(['unmatched-item']),
  created_on: '2026-11-18',
  shared_on: '2026-11-20',
  ...over,
});
