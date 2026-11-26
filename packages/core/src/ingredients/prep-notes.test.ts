import { describe, expect, it } from 'vitest';
import { parseIngredientLine } from './parse';

describe('preparation words without a comma (#383)', () => {
  it.each([
    ['1 can chickpeas drained and rinsed', 'chickpea', 'drained and rinsed'],
    // "fresh" stays in the item (docs/ingredient-parsing.md, Conventions).
    ['chopped fresh parsley', 'fresh parsley', 'chopped'],
    ['1 lb ground beef', 'ground beef', null],
    ['1 tsp smoked paprika', 'smoked paprika', null],
    ['1 tsp dried oregano', 'dried oregano', null],
    ['2 tbsp fresh basil', 'fresh basil', null],
    ['1 cup grated cheddar cheese', 'cheddar cheese', 'grated'],
    ['3 carrots peeled and grated', 'carrot', 'peeled and grated'],
    ['1 onion roughly chopped', 'onion', 'roughly chopped'],
    ['2 chicken breasts patted dry', 'chicken breast', 'patted dry'],
    ['1 pkg frozen spinach thawed and squeezed dry', 'frozen spinach', 'thawed and squeezed dry'],
    ['1 lb potatoes scrubbed and cut into chunks', 'potato', 'scrubbed and cut into chunks'],
    ['1 cup slivered almonds', 'almond', 'slivered'],
    ['1 cup butter at room temperature', 'butter', 'at room temperature'],
    ['1 tbsp parsley to serve', 'parsley', 'to serve'],
  ])('%s', (line, item, note) => {
    const parsed = parseIngredientLine(line);
    expect(parsed.item).toBe(item);
    expect(parsed.note).toBe(note);
    expect(parsed.needsReview).toBe(false);
  });
});
