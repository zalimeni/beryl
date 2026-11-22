// Guards the voice limits in docs/voice.md across the source. It reads every
// string literal, template part, and JSX text in the web app with the
// TypeScript parser, so comments are not checked.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EMPTY_STATE_KEYS, ENDEARMENTS, INTRO_POOLS, SHARE_LINES, VOICE } from './phrases';
import {
  endearmentsIn,
  introProblems,
  plainProblems,
  thirdPersonProblems,
  voiceProblems,
  type PlainKind,
} from './rules';

const WEB = join(__dirname, '../..');
const REPO = join(WEB, '../..');
const PHRASES_FILE = 'lib/voice/phrases.ts';
/** The rules list the banned words, so they are not shown text. */
const RULES_FILE = 'lib/voice/rules.ts';

/** Files whose every string is a label or an error message. */
const PLAIN_FILES = [
  'lib/auth/messages.ts',
  'lib/paprika/messages.ts',
  'lib/recipes/import/messages.ts',
  'lib/recipes/review.ts',
  'lib/recipes/validate.ts',
  'lib/recipes/db.ts',
  'lib/attention/kinds.ts',
  'lib/attention/validate.ts',
  'lib/preferences/errors.ts',
  'lib/preferences/labels.ts',
  'lib/nav/tabs.ts',
  'lib/nav/bar-title.ts',
  'lib/nav/bar-actions.ts',
];

/** Calls whose arguments are error messages. */
const ERROR_CALLS = new Set(['failure', 'errorState']);
/** Object keys whose values are labels or errors. */
const PLAIN_KEYS = new Set(['error', 'label', 'pendingLabel']);
/** JSX attributes that are labels. */
const LABEL_ATTRIBUTES = new Set(['aria-label', 'label', 'placeholder', 'alt', 'pendingLabel']);
/** JSX elements whose text is a label. Components named `…Button` or `…Link` count too. */
const LABEL_ELEMENTS = new Set(['button', 'label', 'legend', 'option', 'summary', 'a', 'Link']);
/** Class names for text that only screen readers hear. */
const HIDDEN_CLASSES = new Set(['visually-hidden']);
/** The end of an `id` that a field points to with `aria-describedby`. */
const DESCRIBED_ID = /-(hint|help|error)\b/;

interface Found {
  file: string;
  text: string;
  /** A label or an error message, which must stay plain; null for other text. */
  plain: PlainKind | null;
  /** Uses a `VOICE` phrase. */
  voiced: boolean;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path);
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return [];
    if (entry.name === 'database.types.ts') return [];
    return [path];
  });
}

const isLabelElement = (tag: string): boolean =>
  LABEL_ELEMENTS.has(tag) || /^[A-Z]\w*(Button|Link)$/.test(tag);

/**
 * The source text of a JSX attribute's value, without quotes or braces:
 * `"x"`, `{'x'}`, and `` {`x-${y}`} `` all work. Null when it is absent.
 */
function attributeValue(element: ts.JsxElement, name: string): string | null {
  for (const attribute of element.openingElement.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== name) continue;
    const init = attribute.initializer;
    if (!init) return '';
    if (ts.isStringLiteral(init)) return init.text;
    if (ts.isJsxExpression(init) && init.expression) {
      const expression = init.expression;
      if (ts.isStringLiteralLike(expression)) return expression.text;
      return expression.getText();
    }
  }
  return null;
}

const classesOf = (element: ts.JsxElement): string[] =>
  (attributeValue(element, 'className') ?? '').split(/\s+/);

/** Whether the element's own text must be plain, and as what. */
function elementKind(element: ts.JsxElement): PlainKind | null {
  const classes = classesOf(element);
  if (attributeValue(element, 'role') === 'alert') return 'error';
  if (classes.some((name) => name === 'error' || name.endsWith('-error'))) return 'error';
  if (/-error\b/.test(attributeValue(element, 'id') ?? '')) return 'error';
  if (isLabelElement(element.openingElement.tagName.getText())) return 'label';
  // Live status text, hidden text, and hints that a field points to.
  if (attributeValue(element, 'aria-live') !== null) return 'label';
  if (classes.some((name) => HIDDEN_CLASSES.has(name))) return 'label';
  if (DESCRIBED_ID.test(attributeValue(element, 'id') ?? '')) return 'label';
  return null;
}

/** Whether the node sits where text must be plain, and as what. */
function plainContext(node: ts.Node): PlainKind | null {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isCallExpression(current) && ERROR_CALLS.has(current.expression.getText())) {
      return 'error';
    }
    if (ts.isPropertyAssignment(current) && PLAIN_KEYS.has(current.name.getText())) {
      return current.name.getText() === 'error' ? 'error' : 'label';
    }
    if (ts.isJsxAttribute(current) && LABEL_ATTRIBUTES.has(current.name.getText())) {
      return 'label';
    }
    if (ts.isJsxElement(current)) {
      const kind = elementKind(current);
      if (kind) return kind;
      // Text in a paragraph is not a label, even inside a form.
      if (current.openingElement.tagName.getText() === 'p') return null;
    }
    if (ts.isFunctionLike(current)) return null;
  }
  return null;
}

function stringsIn(path: string): Found[] {
  const file = relative(WEB, path).split(sep).join('/');
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const wholeFile: PlainKind | null = PLAIN_FILES.includes(file) ? 'error' : null;
  const found: Found[] = [];
  const visit = (node: ts.Node): void => {
    const isText =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      (ts.isJsxText(node) && node.text.trim() !== '');
    const isVoiceUse = ts.isPropertyAccessExpression(node) && node.expression.getText() === 'VOICE';
    if (isText || isVoiceUse) {
      const text = isText ? (node as ts.LiteralLikeNode).text : node.getText();
      const plain = wholeFile ?? plainContext(node);
      // An import path or a module name is not shown to anyone.
      if (!ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent)) {
        found.push({ file, text, plain, voiced: isVoiceUse });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The only lines that may say "I" or "me", or use "!": intro lines, the share line, and the empty-state phrases. */
const FIRST_PERSON_OK = new Set<string>([
  ...Object.values(INTRO_POOLS).flat(),
  ...SHARE_LINES,
  ...EMPTY_STATE_KEYS.map((key) => VOICE[key]),
]);

/**
 * Sign-in button labels that already say "me", as the person's own request. They
 * are older than the intro lines. Do not add to this list.
 */
const ME_LABELS = new Set(['Email me a code', 'Email me a code instead']);

const strings = ['app', 'components', 'lib']
  .flatMap((dir) => sourceFiles(join(WEB, dir)).flatMap(stringsIn))
  .filter((entry) => entry.file !== RULES_FILE);
const show = (list: Found[]): string[] => list.map((entry) => `${entry.file}: ${entry.text}`);

describe('the shared phrases', () => {
  const phrases = Object.entries(VOICE);

  it.each(phrases)('%s has at most one endearment, and only from the list', (_key, text) => {
    const found = endearmentsIn(text);
    expect(found.length).toBeLessThanOrEqual(1);
    for (const word of found) expect(ENDEARMENTS).toContain(word);
  });

  it.each(phrases)('%s is short and keeps to the limits', (_key, text) => {
    expect(text.length).toBeLessThanOrEqual(120);
    expect(voiceProblems(text)).toEqual([]);
  });

  // Only empty-state lines may use "I", "me", or "!". The rest of VOICE may not.
  it.each(phrases.filter(([key]) => !(EMPTY_STATE_KEYS as readonly string[]).includes(key)))(
    '%s says no "I", no "me", and no exclamation mark',
    (_key, text) => {
      expect(thirdPersonProblems(text)).toEqual([]);
    },
  );

  it.each(EMPTY_STATE_KEYS)('empty-state phrase %s has at most one exclamation mark', (key) => {
    expect(introProblems(VOICE[key])).toEqual([]);
  });

  it('uses an endearment in fewer than half of the phrases', () => {
    const withOne = phrases.filter(([, text]) => endearmentsIn(text).length > 0);
    expect(withOne.length * 2).toBeLessThan(phrases.length);
  });
});

describe('the lines that may say "I", "me", or "!"', () => {
  it.each([...FIRST_PERSON_OK])(
    '%j has at most one exclamation mark and no contraction',
    (text) => {
      expect(introProblems(text)).toEqual([]);
    },
  );
});

describe('strings in the web app', () => {
  it('finds the strings to check', () => {
    expect(strings.length).toBeGreaterThan(500);
    expect(strings.some((entry) => entry.plain === 'label')).toBe(true);
    expect(strings.some((entry) => entry.plain === 'error')).toBe(true);
  });

  it('use an endearment only in the shared phrases', () => {
    const outside = strings.filter(
      (entry) => entry.file !== PHRASES_FILE && !entry.voiced && endearmentsIn(entry.text).length,
    );
    expect(show(outside)).toEqual([]);
  });

  it('have no dialect words or phonetic spelling', () => {
    const bad = strings.filter((entry) => !entry.voiced && voiceProblems(entry.text).length);
    expect(show(bad)).toEqual([]);
  });

  it('keep labels and error messages plain', () => {
    const bad = strings.filter(
      (entry) => entry.plain && !entry.voiced && plainProblems(entry.text, entry.plain).length,
    );
    expect(show(bad)).toEqual([]);
  });

  it('say "I", "me", or "!" only in the intro and empty-state phrase lists', () => {
    const bad = strings.filter((entry) => {
      // A literal line from the lists counts only in phrases.ts. A `VOICE.x` use
      // is a name, and the phrase tests above check its text.
      if (entry.file === PHRASES_FILE && FIRST_PERSON_OK.has(entry.text)) return false;
      if (entry.plain === 'label' && ME_LABELS.has(entry.text)) return false;
      return thirdPersonProblems(entry.text).length > 0;
    });
    expect(show(bad)).toEqual([]);
  });

  it('keep intro lines out of labels and errors', () => {
    const lines = new Set<string>([...Object.values(INTRO_POOLS).flat(), ...SHARE_LINES]);
    const bad = strings.filter((entry) => entry.plain && lines.has(entry.text));
    expect(show(bad)).toEqual([]);
  });

  it('never put a shared voiced phrase in a label or an error', () => {
    // "Not to worry." may open an error where nothing is lost.
    const allowed = (entry: Found): boolean =>
      entry.plain === 'error' && entry.text === 'VOICE.notToWorry';
    const bad = strings.filter((entry) => entry.plain && entry.voiced && !allowed(entry));
    expect(show(bad)).toEqual([]);
  });
});

describe('text outside the web app', () => {
  // packages/core and the grocery-sync summaries ("Beryl: …") stay plain.
  const roots = [join(REPO, 'packages/core/src'), join(REPO, 'supabase/functions')];

  it.each(roots)('is plain under %s', (root) => {
    const found = sourceFiles(root).flatMap(stringsIn);
    expect(found.length).toBeGreaterThan(0);
    // Strings here include regular expressions and markup, where "!" is code.
    const problems = (text: string): string[] =>
      plainProblems(text).filter((problem) => problem !== 'exclamation mark');
    const bad = found.filter((entry) => problems(entry.text).length > 0);
    expect(show(bad)).toEqual([]);
  });
});
