import { describe, expect, it } from 'vitest';
import type { Column, Relation, SchemaModel } from './model';
import { render } from './render';

const col = (name: string, extra: Partial<Column> = {}): Column => ({
  name,
  type: 'string',
  nullable: false,
  hasDefault: false,
  identity: null,
  generated: false,
  updatable: true,
  ...extra,
});

const table: Relation = {
  name: 'things',
  kind: 'table',
  updatable: true,
  columns: [
    col('a'),
    col('b', { nullable: true }),
    col('c', { hasDefault: true }),
    col('d', { identity: 'always' }),
    col('e', { identity: 'by-default' }),
    col('f', { generated: true }),
  ],
  relationships: [],
};

const model = (extra: Partial<SchemaModel> = {}): SchemaModel => ({
  relations: [table],
  functions: [],
  enums: [],
  compositeTypes: [],
  ...extra,
});

const squash = (text: string): string => text.replace(/\s+/g, ' ');

describe('render', () => {
  const out = squash(render(model()));

  it.each([
    ['row', 'Row: { a: string b: string | null c: string d: string e: string f: string }'],
    ['insert', 'Insert: { a: string b?: string | null c?: string d?: never e?: string f?: never }'],
    [
      'update',
      'Update: { a?: string b?: string | null c?: string d?: never e?: string f?: never }',
    ],
    ['empty views', 'Views: { [_ in never]: never }'],
    ['empty functions', 'Functions: { [_ in never]: never }'],
  ])('writes the table %s', (_name, expected) => {
    expect(out).toContain(expected);
  });

  it.each<[string, SchemaModel, string]>([
    [
      'a function with no args',
      model({ functions: [{ name: 'f', args: [], returns: 'boolean', signature: '' }] }),
      'f: { Args: never; Returns: boolean }',
    ],
    [
      'a function with an optional arg',
      model({
        functions: [
          {
            name: 'f',
            args: [{ name: 'x', type: 'number', optional: true }],
            returns: 'undefined',
            signature: 'x integer',
          },
        ],
      }),
      'f: { Args: { x?: number }; Returns: undefined }',
    ],
    [
      'overloads',
      model({
        functions: [
          { name: 'f', args: [], returns: 'number', signature: '' },
          {
            name: 'f',
            args: [{ name: 'x', type: 'string', optional: false }],
            returns: 'number',
            signature: 'x text',
          },
        ],
      }),
      'f: { Args: never; Returns: number } | { Args: { x: string }; Returns: number }',
    ],
    [
      'a read-only view',
      model({
        relations: [
          {
            ...table,
            name: 'v',
            kind: 'view',
            updatable: false,
            columns: [col('a', { nullable: true })],
          },
        ],
      }),
      'v: { Row: { a: string | null } Relationships: [] }',
    ],
    [
      'an updatable view',
      model({
        relations: [
          {
            ...table,
            name: 'v',
            kind: 'view',
            columns: [col('a', { nullable: true }), col('b', { nullable: true, updatable: false })],
          },
        ],
      }),
      'Insert: { a?: string | null b?: never }',
    ],
    [
      'an enum and its constant',
      model({ enums: [{ name: 'role', values: ['x', 'y'] }] }),
      'role: ["x", "y"]',
    ],
    [
      'a relationship',
      model({
        relations: [
          {
            ...table,
            relationships: [
              {
                foreignKeyName: 'k',
                columns: ['a'],
                isOneToOne: true,
                referencedRelation: 'r',
                referencedColumns: ['id'],
              },
            ],
          },
        ],
      }),
      'Relationships: [{ foreignKeyName: "k" columns: ["a"] isOneToOne: true referencedRelation: "r" referencedColumns: ["id"] }]',
    ],
    ['a quoted key', model({ enums: [{ name: 'has-dash', values: ['a'] }] }), '"has-dash": "a"'],
  ])('writes %s', (_name, input, expected) => {
    expect(squash(render(input))).toContain(expected);
  });
});
