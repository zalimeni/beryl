import { describe, expect, it } from 'vitest';
import { parseIngredientLine, PARSER_VERSION } from '@beryl/core';
import { buildCorrectionContext } from './context';

const flagged = (text: string, id: string | null = null) => ({
  original_text: text,
  needs_review: true,
  canonical_ingredient_id: id,
});

describe('buildCorrectionContext', () => {
  it('re-parses the stored text with the current parser and version', () => {
    const context = buildCorrectionContext(flagged('2 tbsp olive oil', 'id-1'));
    expect(context.parser_version).toBe(PARSER_VERSION);
    expect(context.parsed).toMatchObject({ quantity: 2, unit: 'tbsp', item: 'olive oil' });
  });

  it('uses the parser reasons for a flagged, matched line', () => {
    const context = buildCorrectionContext(flagged('honey or maple syrup', 'id-1'));
    expect(context.flag_reasons).toEqual(parseIngredientLine('honey or maple syrup').reviewReasons);
    expect(context.flag_reasons).toContain('alternative');
  });

  it('adds unmatched-item for a flagged line with no ingredient', () => {
    expect(buildCorrectionContext(flagged('1 cup zorblat')).flag_reasons).toContain(
      'unmatched-item',
    );
  });

  it('has no reasons for a line that is not flagged', () => {
    const context = buildCorrectionContext({
      original_text: '1 cup zorblat',
      needs_review: false,
      canonical_ingredient_id: null,
    });
    expect(context.flag_reasons).toEqual([]);
  });

  it('keeps the reasons inside the reading to the parser own', () => {
    const context = buildCorrectionContext(flagged('1 cup zorblat'));
    expect(context.parsed.flagReasons).not.toContain('unmatched-item');
  });

  it('is plain JSON', () => {
    const context = buildCorrectionContext(flagged('1 (14 oz) can beans'));
    expect(JSON.parse(JSON.stringify(context))).toEqual(context);
  });
});
