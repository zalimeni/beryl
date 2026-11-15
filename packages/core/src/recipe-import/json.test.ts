import { describe, expect, it } from 'vitest';
import { hasType, isObject, own } from './json';

describe('own', () => {
  it('reads own properties only', () => {
    const node = Object.create({ inherited: 'x' }) as Record<string, unknown>;
    node.mine = 'y';
    expect(own(node, 'mine')).toBe('y');
    expect(own(node, 'inherited')).toBeUndefined();
    expect(own({}, 'constructor')).toBeUndefined();
    expect(own({}, 'toString')).toBeUndefined();
    expect(own({}, '__proto__')).toBeUndefined();
  });

  it('reads a __proto__ key from parsed JSON as plain data', () => {
    const node = JSON.parse('{"__proto__":{"name":"x"},"name":"own"}') as Record<string, unknown>;
    expect(own(node, 'name')).toBe('own');
    expect(Object.getPrototypeOf(node)).toBe(Object.prototype);
  });
});

describe('isObject and hasType', () => {
  it('knows objects from arrays and null', () => {
    expect(isObject({})).toBe(true);
    expect(isObject([])).toBe(false);
    expect(isObject(null)).toBe(false);
    expect(isObject('x')).toBe(false);
  });

  it('ignores an inherited @type', () => {
    const node = Object.create({ '@type': 'Recipe' }) as Record<string, unknown>;
    expect(hasType(node, 'Recipe')).toBe(false);
    expect(hasType({ '@type': 'Recipe' }, 'Recipe')).toBe(true);
  });
});
