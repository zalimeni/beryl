import { describe, expect, it } from 'vitest';
import { typeMapper, type PgType } from './pg-types';

const t = (oid: string, name: string, extra: Partial<PgType> = {}): PgType => ({
  oid,
  name,
  schema: 'pg_catalog',
  kind: 'b',
  element: '0',
  base: '0',
  relationKind: '',
  isArray: false,
  labels: [],
  ...extra,
});

const map = typeMapper([
  t('1', 'uuid'),
  t('2', 'text'),
  t('3', 'timestamptz'),
  t('4', 'date'),
  t('5', 'int4'),
  t('6', 'int2'),
  t('7', 'numeric'),
  t('8', 'bool'),
  t('9', 'jsonb'),
  t('10', '_text', { isArray: true, element: '2' }),
  t('11', 'void', { kind: 'p' }),
  t('12', 'role', { schema: 'public', kind: 'e', labels: ['a', 'b'] }),
  t('13', '_role', { isArray: true, element: '12' }),
  t('14', 'recipes', { schema: 'public', kind: 'c', relationKind: 'r' }),
  t('15', 'recipe_list', { schema: 'public', kind: 'c', relationKind: 'v' }),
  t('16', 'pair', { schema: 'public', kind: 'c', relationKind: 'c' }),
  t('17', 'short_text', { schema: 'public', kind: 'd', base: '2' }),
  t('18', 'other_enum', { schema: 'auth', kind: 'e', labels: ['x', 'y'] }),
  t('19', '_other_enum', { isArray: true, element: '18' }),
  t('20', 'interval'),
  t('21', 'record', { kind: 'p' }),
]);

describe('typeMapper', () => {
  it.each([
    ['1', 'string'],
    ['2', 'string'],
    ['3', 'string'],
    ['4', 'string'],
    ['5', 'number'],
    ['6', 'number'],
    ['7', 'number'],
    ['8', 'boolean'],
    ['9', 'Json'],
    ['10', 'string[]'],
    ['11', 'undefined'],
    ['12', 'Database["public"]["Enums"]["role"]'],
    ['13', 'Database["public"]["Enums"]["role"][]'],
    ['14', 'Database["public"]["Tables"]["recipes"]["Row"]'],
    ['15', 'Database["public"]["Views"]["recipe_list"]["Row"]'],
    ['16', 'Database["public"]["CompositeTypes"]["pair"]'],
    ['17', 'string'],
    ['18', '"x" | "y"'],
    ['19', '("x" | "y")[]'],
    ['20', 'unknown'],
    ['21', 'Record<string, unknown>'],
    ['404', 'unknown'],
  ])('maps type %s to %s', (oid, expected) => {
    expect(map(oid)).toBe(expected);
  });
});
