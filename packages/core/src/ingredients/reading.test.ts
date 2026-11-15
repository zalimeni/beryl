import { describe, expect, it } from 'vitest';
import { parseIngredientLine } from './parse';
import { buildParserReading } from './reading';

describe('buildParserReading', () => {
  it('copies the fields of a plain line', () => {
    const reading = buildParserReading(parseIngredientLine('2 tbsp olive oil'));
    expect(reading).toEqual({
      quantity: 2,
      quantityMax: null,
      unit: 'tbsp',
      item: 'olive oil',
      note: null,
      packageSize: null,
      flagReasons: [],
    });
  });

  it('keeps a range, a note, and a package size', () => {
    const reading = buildParserReading(
      parseIngredientLine('1 (14 oz) can diced tomatoes, drained'),
    );
    expect(reading.packageSize).toEqual({ quantity: 14, unit: 'oz' });
    expect(reading.unit).toBe('can');
    expect(reading.note).toContain('drained');
    expect(buildParserReading(parseIngredientLine('3-4 cloves garlic'))).toMatchObject({
      quantity: 3,
      quantityMax: 4,
    });
  });

  it('carries the parser flag reasons by default', () => {
    expect(buildParserReading(parseIngredientLine('butter or oil')).flagReasons).toEqual(
      parseIngredientLine('butter or oil').reviewReasons,
    );
  });

  it('lets the caller pass a longer reason list', () => {
    const parsed = parseIngredientLine('1 cup zorblat');
    expect(buildParserReading(parsed, ['unmatched-item']).flagReasons).toEqual(['unmatched-item']);
  });

  it('does not share arrays or objects with its input', () => {
    const parsed = parseIngredientLine('1 (14 oz) can beans');
    const reading = buildParserReading(parsed);
    expect(reading.packageSize).not.toBe(parsed.packageSize);
    expect(reading.flagReasons).not.toBe(parsed.reviewReasons);
  });

  it('has the same keys for every line, in a fixed order', () => {
    const keys = ['quantity', 'quantityMax', 'unit', 'item', 'note', 'packageSize', 'flagReasons'];
    for (const line of ['salt', '1 cup rice', 'For the sauce:', '']) {
      expect(Object.keys(buildParserReading(parseIngredientLine(line)))).toEqual(keys);
    }
  });

  it('survives a round trip through JSON', () => {
    const reading = buildParserReading(parseIngredientLine('1 (14 oz) can beans'));
    expect(JSON.parse(JSON.stringify(reading))).toEqual(reading);
  });
});
