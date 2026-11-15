import { describe, expect, it } from 'vitest';
import { joinDescriptorCommas } from './commas';

describe('joinDescriptorCommas', () => {
  it.each([
    ['4 boneless, skinless chicken thighs', '4 boneless  skinless chicken thighs'],
    ['1/2 cup dry, unoaked white wine', '1/2 cup dry  unoaked white wine'],
    ['1 lb small, waxy potatoes', '1 lb small  waxy potatoes'],
  ])('joins the comma in %j', (text, joined) => {
    expect(joinDescriptorCommas(text)).toBe(joined);
  });

  it.each([
    '1 lb chicken, cut into strips',
    '2 cups white, divided',
    '1 cup fresh, packed',
    '1 large, about 8 oz',
    'Kosher salt, to taste',
    'dry, white wine',
    '1 cup red (dry, fruity) wine',
  ])('keeps the comma in %j', (text) => {
    expect(joinDescriptorCommas(text)).toBe(text);
  });
});
