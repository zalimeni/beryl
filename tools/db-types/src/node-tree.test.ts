import { describe, expect, it } from 'vitest';
import { parseNodeTree, viewColumnOrigins } from './node-tree';

describe('parseNodeTree', () => {
  it.each<[string, string, unknown]>([
    ['a null', '<>', null],
    ['an atom', '42', '42'],
    ['a list of quoted strings', '("a" "b c")', ['a', 'b c']],
    ['an escaped atom', 'a\\ b', 'a b'],
    ['an empty quoted string', '""', ''],
    [
      'a node',
      '{ALIAS :aliasname l :colnames <>}',
      { node: 'ALIAS', fields: { aliasname: 'l', colnames: null } },
    ],
    [
      'a multi-token field',
      '{CONST :constvalue 4 [ 1 0 ]}',
      { node: 'CONST', fields: { constvalue: ['4', '[', '1', '0', ']'] } },
    ],
  ])('reads %s', (_name, text, expected) => {
    expect(parseNodeTree(text)).toEqual(expected);
  });

  it.each([['({QUERY'], ['{X :a 1} 2'], ['{X b}']])('rejects %s', (text) => {
    expect(() => parseNodeTree(text)).toThrow();
  });
});

const entry = (resno: number, tbl: string, col: number, junk = false): string =>
  `{TARGETENTRY :expr {VAR :varno 1} :resno ${resno} :resname c${resno} :resorigtbl ${tbl} :resorigcol ${col} :resjunk ${junk}}`;

describe('viewColumnOrigins', () => {
  it('maps plain column references and skips expressions and junk', () => {
    const inner = `{QUERY :targetList (${entry(1, '999', 9)})}`;
    const text = `({QUERY :rtable ({RANGETBLENTRY :subquery ${inner}}) :targetList (${entry(1, '100', 2)} ${entry(2, '0', 0)} ${entry(3, '100', 1, true)})})`;
    expect([...viewColumnOrigins(text)]).toEqual([[1, { relation: '100', column: 2 }]]);
  });

  it('throws when the rule is not a query', () => {
    expect(() => viewColumnOrigins('({ALIAS :aliasname x})')).toThrow('not a query');
  });
});
