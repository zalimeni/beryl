// GENERATED from packages/core/src/ingredients/version.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * The version of the ingredient parser and its flag rule.
 *
 * RULE: raise this in any change that alters parse output or the flag rule.
 * That covers the parser, the unit table, the word lists, and `flagReasons`.
 * A change that cannot alter any output, such as a refactor or a comment,
 * does not need a new version.
 *
 * Why: every correction a person makes is stored with the version that made
 * the first reading. A later step turns corrections into test cases. A test
 * case is only meaningful beside the parser that was wrong, so the version
 * says which parser to blame.
 *
 * The version is a plain string, such as "2". `version.test.ts` fails when
 * the output on a small frozen sample changes and this value does not.
 */
export const PARSER_VERSION = '11';
