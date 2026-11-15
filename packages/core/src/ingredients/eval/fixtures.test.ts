import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizeUnit } from '../units';
import { FIXTURE_SETS, loadFixtures } from './fixtures';

/**
 * SHA-256 of each blind fixture file. Blind sets are frozen: if one of these
 * hashes changes, someone edited a set that was meant to stay untouched.
 * Only change a hash on purpose, and say why in the commit.
 */
const BLIND_HASHES: Record<string, string> = {
  holdout3: '986ec7c4a9bf1cdf6442944dff01db2033f816c33b83c350b1395a850698407b',
  holdout2: '16c53556b0665dfc06617423ae63e27a5468b1e560561603ec7bcc502a253769',
  real: '2dcc1ed5a3d12611d4b039d494e0d18d242e9a30b560aad71872c68f40793fd0',
  'real2-blind': '036b608e9741af20b759c6b493d93e03c82659a5c36ea9a144eb24878dab49b7',
  holdout: '92fb1705aafbf3d5b60dea6e76db371b50afcece5ac247a7a4a8ea6e43209305',
};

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
      } else {
        expect(f.item, f.id).toBeTruthy();
        expect(f.item, f.id).toBe(f.item?.toLowerCase());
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

describe('blind sets stay frozen', () => {
  for (const { name, blind } of FIXTURE_SETS.filter((s) => s.blind)) {
    it(`${name} has not changed`, () => {
      const url = new URL(`../../../testdata/ingredients/${name}.json`, import.meta.url);
      const hash = createHash('sha256')
        .update(readFileSync(fileURLToPath(url)))
        .digest('hex');
      expect(blind).toBe(true);
      expect(hash).toBe(BLIND_HASHES[name]);
    });
  }
});
