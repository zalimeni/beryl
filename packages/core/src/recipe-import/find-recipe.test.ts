import { describe, expect, it } from 'vitest';
import { findRecipeNodes, indexById, resolveRef, walkGraph } from './find-recipe';

const find = (roots: unknown[]) => findRecipeNodes(roots, indexById(roots));

describe('findRecipeNodes', () => {
  const recipe = { '@type': 'Recipe', name: 'Soup' };

  it.each([
    ['a direct object', [recipe]],
    ['a top-level array', [[{ '@type': 'WebSite' }, recipe]]],
    ['@graph', [{ '@graph': [{ '@type': 'WebSite' }, recipe] }]],
    ['mainEntity', [{ '@type': 'WebPage', mainEntity: recipe }]],
    ['mainEntityOfPage', [{ '@type': 'Article', mainEntityOfPage: recipe }]],
    ['mainEntity as a list', [{ mainEntity: [{ '@type': 'Thing' }, recipe] }]],
    ['a nested graph', [{ mainEntity: { '@graph': [recipe] } }]],
  ])('finds a recipe in %s', (_name, roots) => {
    expect(find(roots)).toEqual([recipe]);
  });

  it.each([
    ['a string', 'Recipe'],
    ['a list', ['Article', 'Recipe']],
    ['a schema.org address', 'https://schema.org/Recipe'],
    ['a prefixed name', 'schema:Recipe'],
  ])('reads @type as %s', (_name, type) => {
    expect(find([{ '@type': type, name: 'Soup' }])).toHaveLength(1);
  });

  it.each(['recipe', 'RecipeBook', 'NotARecipe', 7, null])('ignores @type %j', (type) => {
    expect(find([{ '@type': type }])).toEqual([]);
  });

  it('returns recipes in page order', () => {
    const first = { '@type': 'Recipe', name: 'A' };
    const second = { '@type': 'Recipe', name: 'B' };
    expect(find([{ '@graph': [first] }, second])).toEqual([first, second]);
  });

  it('follows an @id reference to a recipe', () => {
    const full = { '@type': 'Recipe', '@id': '#r', name: 'Soup' };
    const roots = [{ '@graph': [{ mainEntity: { '@id': '#r' } }, full] }];
    expect(find(roots)).toEqual([full]);
  });

  it('does not loop on self-references', () => {
    const page: Record<string, unknown> = { '@type': 'WebPage', '@id': '#p' };
    page.mainEntity = { '@id': '#p' };
    expect(find([page])).toEqual([]);
  });

  it('ignores recipes in places it does not look', () => {
    expect(find([{ '@type': 'Thing', about: recipe, hasPart: [recipe] }])).toEqual([]);
  });

  it('ignores non-object values', () => {
    expect(find([null, 3, 'x', [null, [3]]])).toEqual([]);
  });

  it('does not read @type or @graph from the prototype chain', () => {
    const inherited = Object.create({ '@type': 'Recipe', '@graph': [recipe] }) as unknown;
    expect(find([inherited])).toEqual([]);
  });

  it('stops at a fixed depth', () => {
    let deep: unknown = recipe;
    for (let level = 0; level < 30; level += 1) deep = { mainEntity: deep };
    expect(find([deep])).toEqual([]);
  });
});

describe('indexById and resolveRef', () => {
  const org = { '@id': 'https://x.test/#org', '@type': 'Organization', name: 'X' };
  const roots = [{ '@graph': [org, { '@type': 'Recipe', publisher: { '@id': org['@id'] } }] }];
  const index = indexById(roots);

  it('indexes nodes that have more than an id', () => {
    expect(index.get('https://x.test/#org')).toBe(org);
  });

  it('resolves a bare reference and leaves other values alone', () => {
    expect(resolveRef({ '@id': 'https://x.test/#org' }, index)).toBe(org);
    expect(resolveRef({ '@id': 'https://x.test/#missing' }, index)).toEqual({
      '@id': 'https://x.test/#missing',
    });
    expect(resolveRef({ '@id': 'https://x.test/#org', name: 'Own' }, index)).toEqual({
      '@id': 'https://x.test/#org',
      name: 'Own',
    });
    expect(resolveRef('text', index)).toBe('text');
  });

  it('uses a Map, so an id such as __proto__ is harmless', () => {
    const hostile = [
      { '@id': '__proto__', name: 'x' },
      { '@id': 'constructor', name: 'y' },
    ];
    const graph = walkGraph(hostile);
    expect(graph.index.get('__proto__')).toBe(hostile[0]);
    expect(resolveRef({ '@id': 'toString' }, graph.index)).toEqual({ '@id': 'toString' });
  });
});

describe('walkGraph', () => {
  it('lists every object node it reaches', () => {
    const graph = walkGraph([{ a: { b: {} }, c: [{}, 1, null] }]);
    expect(graph.nodes).toHaveLength(4);
  });

  it('stops at a fixed depth', () => {
    let deep: unknown = { end: true };
    for (let level = 0; level < 50; level += 1) deep = { next: deep };
    expect(walkGraph([deep]).nodes.length).toBeLessThanOrEqual(10);
  });
});
