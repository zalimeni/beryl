import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizeUnit } from '../units';
import { ALL_FIELDS, FIXTURE_DIR, FIXTURE_SETS, asserts, loadFixtures } from './fixtures';

/**
 * SHA-256 of each hand-labelled blind fixture file. Blind sets are frozen: if one of these
 * hashes changes, someone edited a set that was meant to stay untouched.
 * Only change a hash on purpose, and say why in the commit.
 */
const BLIND_HASHES: Record<string, string> = {
  holdout3: '986ec7c4a9bf1cdf6442944dff01db2033f816c33b83c350b1395a850698407b',
  holdout2: '16c53556b0665dfc06617423ae63e27a5468b1e560561603ec7bcc502a253769',
  real: '2dcc1ed5a3d12611d4b039d494e0d18d242e9a30b560aad71872c68f40793fd0',
  'real2-blind': '036b608e9741af20b759c6b493d93e03c82659a5c36ea9a144eb24878dab49b7',
  holdout: '92fb1705aafbf3d5b60dea6e76db371b50afcece5ac247a7a4a8ea6e43209305',
  holdout4: 'c654cc17e9ed83c43f52de82169fff7743a45b39b28dd4212c56161513acb714',
};

/**
 * Hashes of the generated blind sets. The corrections export rewrites this
 * file after each run, and only for generated sets (checked below), so it
 * cannot weaken the frozen hashes above. A hand edit to a generated blind
 * file still fails the check until the export runs again.
 */
const GENERATED_HASHES = JSON.parse(
  readFileSync(join(FIXTURE_DIR, 'generated-blind-hashes.json'), 'utf8'),
) as Record<string, string>;

const normalizeRaw = (raw: string): string => raw.trim().replace(/\s+/g, ' ').toLowerCase();

describe.each(FIXTURE_SETS)('$name fixtures', ({ name }) => {
  const fixtures = loadFixtures(name);

  it('has unique ids and unique lines', () => {
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(fixtures.length);
    expect(new Set(fixtures.map((f) => normalizeRaw(f.raw))).size).toBe(fixtures.length);
  });

  it('uses well-formed fields', () => {
    for (const f of fixtures) {
      const range = Array.isArray(f.quantity);
      const quantityOk =
        f.quantity === null ||
        typeof f.quantity === 'number' ||
        (range && f.quantity.length === 2 && f.quantity[0] <= f.quantity[1]);
      expect(quantityOk, f.id).toBe(true);
      expect(typeof f.shape, f.id).toBe('string');
      if (f.shape === 'header') {
        expect([f.quantity, f.unit, f.item, f.note, f.packageSize ?? null], f.id).toEqual([
          null,
          null,
          null,
          null,
          null,
        ]);
      } else if (asserts(f, 'item')) {
        expect(f.item, f.id).toBeTruthy();
        expect(f.item, f.id).toBe(f.item?.toLowerCase());
      }
      if (f.assert !== undefined) {
        expect(
          f.assert.every((field) => ALL_FIELDS.includes(field)),
          f.id,
        ).toBe(true);
        expect(new Set(f.assert).size, f.id).toBe(f.assert.length);
        // A line must assert at least one headline field, or it could never be wrong.
        expect(
          f.assert.some((field) => ['quantity', 'unit', 'item'].includes(field)),
          f.id,
        ).toBe(true);
      }
    }
  });

  it('writes known units and package sizes in canonical form', () => {
    for (const f of fixtures) {
      // A unit outside the table is allowed: it marks a unit we do not support yet.
      if (f.unit !== null && normalizeUnit(f.unit) !== null) {
        expect(normalizeUnit(f.unit), f.id).toBe(f.unit);
      }
      if (f.packageSize) {
        expect(normalizeUnit(f.packageSize.unit), f.id).toBe(f.packageSize.unit);
        expect(f.packageSize.quantity, f.id).toBeGreaterThan(0);
      }
    }
  });
});

describe('fixture sets together', () => {
  it('shares no line between two sets', () => {
    const seen = new Map<string, string>();
    for (const { name } of FIXTURE_SETS) {
      for (const f of loadFixtures(name)) {
        const key = normalizeRaw(f.raw);
        expect(seen.get(key), `"${f.raw}" is in ${seen.get(key)} and ${name}`).toBeUndefined();
        seen.set(key, name);
      }
    }
  });

  it('covers the shapes the issue asks for', () => {
    const shapes = new Set(
      FIXTURE_SETS.flatMap(({ name }) => loadFixtures(name).map((f) => f.shape)),
    );
    for (const shape of [
      'int',
      'fraction',
      'mixed',
      'unicode',
      'decimal',
      'range',
      'count',
      'size',
      'package',
      'prep',
      'no-qty',
      'alternative',
      'header',
      'metric',
      'abbrev',
      'plural',
      'messy',
    ]) {
      expect(shapes.has(shape), shape).toBe(true);
    }
  });

  it('has the minimum number of hand-written lines in dev2 and holdout2', () => {
    expect(loadFixtures('dev2').length).toBeGreaterThanOrEqual(80);
    expect(loadFixtures('holdout2').length).toBeGreaterThanOrEqual(60);
  });

  it('has the minimum number of hand-written lines in holdout3', () => {
    expect(loadFixtures('holdout3').length).toBeGreaterThanOrEqual(80);
  });

  it('has the minimum number of hand-written lines in holdout4', () => {
    expect(loadFixtures('holdout4').length).toBeGreaterThanOrEqual(120);
  });

  it('has the minimum number of hand-written lines in dev3', () => {
    expect(loadFixtures('dev3').length).toBeGreaterThanOrEqual(150);
  });

  it('has at least 300 real-world lines in the real set', () => {
    expect(loadFixtures('real').length).toBeGreaterThanOrEqual(300);
  });

  it('has at least 200 lines in each half of the second real capture', () => {
    expect(loadFixtures('real2-tune').length).toBeGreaterThanOrEqual(200);
    expect(loadFixtures('real2-blind').length).toBeGreaterThanOrEqual(200);
  });
});

describe('historical sets', () => {
  it('are blind hand-labelled sets, so a new set is never born historical', () => {
    const historical = FIXTURE_SETS.filter((s) => s.historical).map((s) => s.name);
    expect(historical.sort()).toEqual(['holdout', 'holdout2', 'holdout3', 'real']);
    for (const set of FIXTURE_SETS.filter((s) => s.historical)) {
      expect(set.blind && !set.generated, set.name).toBe(true);
    }
  });
});

describe('blind sets stay frozen', () => {
  it('keeps generated hashes for generated blind sets only', () => {
    const generated = FIXTURE_SETS.filter((s) => s.blind && s.generated).map((s) => s.name);
    expect(Object.keys(GENERATED_HASHES).sort()).toEqual(generated.sort());
    for (const name of Object.keys(BLIND_HASHES)) {
      expect(generated, name).not.toContain(name);
    }
  });

  for (const { name, blind, generated } of FIXTURE_SETS.filter((s) => s.blind)) {
    it(`${name} has not changed`, () => {
      const url = new URL(`../../../testdata/ingredients/${name}.json`, import.meta.url);
      const hash = createHash('sha256')
        .update(readFileSync(fileURLToPath(url)))
        .digest('hex');
      expect(blind).toBe(true);
      expect(hash).toBe(generated ? GENERATED_HASHES[name] : BLIND_HASHES[name]);
    });
  }
});

describe('corrections export files', () => {
  const read = (name: string): unknown =>
    JSON.parse(readFileSync(join(FIXTURE_DIR, name), 'utf8')) as unknown;
  const state = read('corrections-state.json') as {
    newestExported: string | null;
    lines: Record<string, number>;
    synonymCandidates: number;
  };

  it('keeps a state of a date and counts only', () => {
    expect(Object.keys(state).sort()).toEqual(['lines', 'newestExported', 'synonymCandidates']);
    if (state.newestExported !== null) {
      expect(state.newestExported).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('counts the lines that are in the files', () => {
    expect(state.lines).toEqual({
      'corrections-tune': loadFixtures('corrections-tune').length,
      'corrections-blind': loadFixtures('corrections-blind').length,
      'corrections-unlabelled': (read('corrections-unlabelled.json') as unknown[]).length,
    });
    expect(state.synonymCandidates).toBe((read('corrections-synonyms.json') as unknown[]).length);
  });

  it('marks generated lines with the app source', () => {
    for (const name of ['corrections-tune', 'corrections-blind']) {
      expect(
        loadFixtures(name)
          .filter((f) => f.source !== 'app')
          .map((f) => f.id),
      ).toEqual([]);
    }
  });
});
