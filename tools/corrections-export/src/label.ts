import type {
  AssertedField,
  ExpectedQuantity,
  Fixture,
} from '@beryl/core/src/ingredients/eval/fixtures';
import type { CleanRow, Kind, Reading } from './rows';

/** A fixture before it gets its id. */
export type DraftFixture = Omit<Fixture, 'id'>;

/** A line with no known right reading, kept for a later labelling round. */
export interface UnlabelledLine {
  raw: string;
  kind: Kind;
  /** What the parser read. */
  parsed: Reading;
}

export type Outcome =
  | { type: 'fixture'; fixture: DraftFixture }
  | { type: 'unlabelled'; line: UnlabelledLine }
  | { type: 'invalid' };

/** The source category of every exported line. */
export const SOURCE = 'app';

function expected(q: number | null, max: number | null): ExpectedQuantity | 'invalid' {
  if (q === null) return max === null ? null : 'invalid';
  if (max === null || max === q) return q;
  return max > q ? [q, max] : 'invalid';
}

function fixture(
  row: CleanRow,
  fields: {
    quantity: ExpectedQuantity | 'invalid';
    unit: string | null;
    item: string | null;
    note: string | null;
    packageSize?: Reading['packageSize'];
    assert?: AssertedField[];
  },
): Outcome {
  if (fields.quantity === 'invalid') return { type: 'invalid' };
  const draft: DraftFixture = {
    raw: row.text,
    quantity: fields.quantity,
    unit: fields.unit,
    item: fields.item,
    note: fields.note,
    shape: row.kind,
    source: SOURCE,
  };
  if (fields.packageSize) draft.packageSize = fields.packageSize;
  if (fields.assert) draft.assert = fields.assert;
  const ingredient = row.corrected?.ingredient;
  if (ingredient) draft.ingredient = ingredient;
  return { type: 'fixture', fixture: draft };
}

const unlabelled = (row: CleanRow): Outcome => ({
  type: 'unlabelled',
  line: { raw: row.text, kind: row.kind, parsed: row.parsed },
});

/** The person said the parser was right: the reading is the label. */
function confirmed(row: CleanRow): Outcome {
  const p = row.parsed;
  if (p.item === null) return unlabelled(row);
  return fixture(row, {
    quantity: expected(p.quantity, p.quantityMax),
    unit: p.unit,
    item: p.item,
    note: p.note,
    packageSize: p.packageSize,
  });
}

/**
 * The person typed the right reading. It has amounts, a unit, and a note,
 * but no item text, so the item is not asserted. `item` keeps what the
 * parser read, for reference only.
 */
function fixed(row: CleanRow): Outcome {
  const c = row.corrected;
  if (
    c === null ||
    c.quantity === undefined ||
    c.quantityMax === undefined ||
    c.unit === undefined ||
    c.note === undefined
  ) {
    return { type: 'invalid' };
  }
  return fixture(row, {
    quantity: expected(c.quantity, c.quantityMax),
    unit: c.unit,
    item: row.parsed.item,
    note: c.note,
    assert: ['quantity', 'unit', 'note'],
  });
}

/**
 * The person chose an ingredient. The amount and unit count as confirmed
 * where the stored line still agrees with the parser. The item is not
 * asserted: the parsed item and the chosen name become a synonym candidate.
 */
function matched(row: CleanRow): Outcome {
  const p = row.parsed;
  const c = row.corrected ?? {};
  const assert: AssertedField[] = [];
  if (c.quantity === p.quantity && c.quantityMax === p.quantityMax) assert.push('quantity');
  if (c.unit === p.unit) assert.push('unit');
  if (assert.length === 0) return unlabelled(row);
  return fixture(row, {
    quantity: expected(p.quantity, p.quantityMax),
    unit: p.unit,
    item: p.item,
    note: p.note,
    assert,
  });
}

/** What one correction says about its line. */
export function toOutcome(row: CleanRow): Outcome {
  switch (row.kind) {
    case 'confirmed_right':
      return confirmed(row);
    case 'fixed_reading':
      return fixed(row);
    case 'matched_ingredient':
    case 'new_ingredient':
      return matched(row);
    case 'reported_wrong':
    case 'line_edited':
      return unlabelled(row);
  }
}
