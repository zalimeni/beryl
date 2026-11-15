import { describe, expect, it } from 'vitest';
import {
  UNIT_TABLE,
  buildUnitIndex,
  getUnit,
  impliesOne,
  isContainerUnit,
  normalizeUnit,
  unitKind,
  type UnitDefinition,
} from './units';

describe('normalizeUnit', () => {
  it.each([
    ['tablespoons', 'tbsp'],
    ['Tbsp.', 'tbsp'],
    ['TBS', 'tbsp'],
    ['c.', 'cup'],
    ['lbs', 'lb'],
    ['litres', 'l'],
    ['fl oz', 'fl oz'],
    ['fl. oz.', 'fl oz'],
    ['fluid ounces', 'fl oz'],
    ['tins', 'can'],
    ['bunches', 'bunch'],
    ['ribs', 'rib'],
    ['strips', 'strip'],
    ['filets', 'fillet'],
    ['loaves', 'loaf'],
    ['gm', 'g'],
    ['kilos', 'kg'],
    ['mls', 'ml'],
    ['decilitres', 'dl'],
    ['dessertspoon', 'dsp'],
    ['pkt', 'package'],
    ['punnets', 'punnet'],
    ['containers', 'container'],
    ['leaves', 'leaf'],
    ['bundle', 'bunch'],
    ['tblsp', 'tbsp'],
    ['tbspn', 'tbsp'],
    ['teaspoonful', 'tsp'],
    ['cupful', 'cup'],
    ['gr', 'g'],
    ['nubs', 'nub'],
    ['dab', 'dab'],
  ])('maps %j to %j', (token, key) => {
    expect(normalizeUnit(token)).toBe(key);
  });

  it.each(['', 'onion', 'large', 'inch', 'cups flour'])('does not know %j', (token) => {
    expect(normalizeUnit(token)).toBeNull();
  });

  it('accepts null and undefined', () => {
    expect(normalizeUnit(null)).toBeNull();
    expect(normalizeUnit(undefined)).toBeNull();
  });
});

describe('unit kinds and traits', () => {
  it.each([
    ['cup', 'volume'],
    ['ml', 'volume'],
    ['lb', 'weight'],
    ['g', 'weight'],
    ['clove', 'count'],
    ['dozen', 'count'],
    ['can', 'other'],
    ['pinch', 'other'],
  ])('%s is %s', (key, kind) => {
    expect(unitKind(key)).toBe(kind);
  });

  it('knows containers and small amounts', () => {
    expect(isContainerUnit('can')).toBe(true);
    expect(isContainerUnit('cup')).toBe(false);
    expect(impliesOne('pinch')).toBe(true);
    expect(impliesOne('can')).toBe(false);
    expect(isContainerUnit('carton')).toBe(true);
    expect(isContainerUnit('container')).toBe(true);
    expect(isContainerUnit('fillet')).toBe(false);
    expect(impliesOne('drizzle')).toBe(true);
    expect(unitKind('fillet')).toBe('count');
    expect(getUnit('nope')).toBeNull();
    expect(unitKind(null)).toBeNull();
  });
});

describe('the unit table', () => {
  it('builds without conflicts', () => {
    expect(() => buildUnitIndex(UNIT_TABLE)).not.toThrow();
  });

  it('resolves every alias to its own key', () => {
    for (const unit of UNIT_TABLE) {
      for (const alias of unit.aliases) expect(normalizeUnit(alias), alias).toBe(unit.key);
    }
  });

  it('writes aliases in lowercase without dots', () => {
    for (const unit of UNIT_TABLE) {
      for (const alias of unit.aliases) expect(alias).toBe(alias.toLowerCase().replace(/\./g, ''));
    }
  });

  it('rejects an alias used by two units', () => {
    const clash: UnitDefinition[] = [
      { key: 'a', kind: 'other', aliases: ['a', 'shared'] },
      { key: 'b', kind: 'other', aliases: ['b', 'shared'] },
    ];
    expect(() => buildUnitIndex(clash)).toThrow(/shared/);
  });

  it('rejects a unit that does not list its own key', () => {
    expect(() => buildUnitIndex([{ key: 'a', kind: 'other', aliases: ['b'] }])).toThrow(/own key/);
  });

  it('rejects a duplicate key', () => {
    const twice: UnitDefinition = { key: 'a', kind: 'other', aliases: ['a'] };
    expect(() => buildUnitIndex([twice, twice])).toThrow(/duplicate/);
  });
});
