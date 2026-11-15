import { extractRecipeFromHtml } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { anonymizeOpenTag, buildStructurePage } from './anonymize';
import { fillString } from './filler';
import { PROSE_WORDS, RECIPE_PAGE } from './fixtures';

const built = buildStructurePage(RECIPE_PAGE);
// The first block was pretty-printed on the page, so compare it without layout.
const page = { ...built, html: built.html.replace(/\n\s*/g, '').replace(/": /g, '":') };

describe('structure page', () => {
  it('keeps no word of the original prose', () => {
    for (const word of PROSE_WORDS) {
      expect(page.html.toLowerCase(), word).not.toContain(word.toLowerCase());
    }
  });

  it('keeps no address', () => {
    expect(page.html).not.toMatch(/quillon|schema\.org|\.net|\.jpg|www\./i);
    const addresses = page.html.match(/https?:[^"\s<]*/g) ?? [];
    expect(addresses.length).toBeGreaterThan(0);
    for (const address of addresses) expect(address).toMatch(/^https:\/\/example\.com\//);
  });

  it('keeps durations, numbers, booleans, and digits in yield and nutrition', () => {
    expect(page.html).toContain('"prepTime":"PT15M"');
    expect(page.html).toContain('"cookTime":"PT1H30M"');
    expect(page.html).toContain('"reviewCount":127');
    expect(page.html).toContain('"ratingValue":"4.8"');
    expect(page.html).toContain('"isAccessibleForFree":true');
    expect(page.html).toContain('"position":1');
    expect(page.html).toContain('"6 servings"');
    expect(page.html).toContain('"calories":"320 calories"');
    expect(page.html).toContain('"fatContent":"12 g"');
  });

  it('keeps types, keys, and nesting', () => {
    expect(page.html).toContain('"@type":["Recipe"]');
    expect(page.html).toContain('"@type":"HowToStep"');
    expect(page.html).toContain('"@context":"https://example.com/"');
    expect(page.html).toContain('"recipeInstructions":[');
    expect(page.html).toContain('"nutrition":{"@type":"NutritionInformation"');
  });

  it('keeps tag and entity shapes with filler words', () => {
    expect(page.html).toMatch(/<b>[a-z]+<\/b>/);
    expect(page.html).toContain('&amp;');
    expect(page.html).toContain('&frac12;');
    expect(page.html).toMatch(/<br>/);
  });

  it('keeps the number of ingredients and steps, so the extractor still reads it', () => {
    const recipe = extractRecipeFromHtml(page.html, 'https://example.com/');
    expect(recipe).not.toBeNull();
    expect(recipe?.ingredients).toHaveLength(3);
    expect(recipe?.steps).toHaveLength(2);
    expect(recipe?.servings).toBe(6);
    expect(recipe?.activeMinutes).toBe(105);
  });

  it('keeps links between @id values', () => {
    const ids = page.html.match(/"@id":"([^"]+)"/g) ?? [];
    const recipeId = ids.find((id) => id.includes('#recipe'));
    expect(recipeId).toBeDefined();
    const mainPage = recipeId!.replace('#recipe', '').replace('"@id":"', '').replace(/"$/, '');
    expect(page.html).toContain(`"mainEntityOfPage":{"@id":"${mainPage}"}`);
  });

  it('keeps how the scripts were embedded', () => {
    expect(page.blocks).toBe(2);
    const scripts = page.html.match(/<script[^>]*>/g);
    expect(scripts).toEqual([
      '<script type="application/ld+json" class=x data-x="x">'.replace('class=x', 'class="x"'),
      '<script type="application/ld+json">',
    ]);
    expect(built.html).toContain('<!--\n{');
    expect(built.html).toContain('\n-->');
    expect(page.html.indexOf('WebSite')).toBeLessThan(page.html.indexOf('BreadcrumbList'));
  });

  it('masks a block that is not JSON, letters only', () => {
    const broken = buildStructurePage(
      '<script type="application/ld+json">{"name": "Secret Soup" oops 12</script>',
    );
    expect(broken.readable).toBe(0);
    expect(broken.html).not.toMatch(/secret|soup|oops/i);
    expect(broken.html).toContain('12');
  });

  it('never lets a string close the script', () => {
    const hostile = buildStructurePage(
      '<script type="application/ld+json">{"name":"a </script><script>x</script> <!-- b"}</script>',
    );
    expect(hostile.html.match(/<\/script/gi)).toHaveLength(1);
    expect(hostile.html).not.toContain('<!--');
  });
});

describe('filler', () => {
  it('keeps length, case, punctuation, and line breaks', () => {
    const out = fillString('Hello, World!\nSECOND line.');
    expect(out).toMatch(/^[A-Z][a-z]{4}, [A-Z][a-z]{4}!\n[A-Z]{6} [a-z]{4}\.$/);
  });

  it('replaces digits and unknown entities', () => {
    expect(fillString('12')).toBe('00');
    expect(fillString('&#8217;')).toBe('&#8217;');
    expect(fillString('&bogus;')).not.toContain('bogus');
  });

  it('drops attribute values and blocked tags', () => {
    expect(fillString('<a href="https://site.test/x" class="big">link</a>')).toMatch(
      /^<a href="x" class="x">[a-z]{4}<\/a>$/,
    );
    expect(fillString('<script>x</script>')).toMatch(/^<span>[a-z]<\/span>$/);
  });
});

describe('script open tag', () => {
  it('keeps attribute names and the type, and replaces other values', () => {
    expect(anonymizeOpenTag('<script type="application/ld+json" id="secret-id">')).toBe(
      '<script type="application/ld+json" id="x">',
    );
    expect(anonymizeOpenTag("<script type='application/ld+json' defer>")).toBe(
      "<script type='application/ld+json' defer>",
    );
  });
});
