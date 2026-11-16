// Guards the voice limits in docs/voice.md across the source. It reads every
// string literal, template part, and JSX text in the web app with the
// TypeScript parser, so comments are not checked.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ENDEARMENTS, VOICE } from './phrases';
import { endearmentsIn, plainProblems, voiceProblems } from './rules';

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
/** JSX elements whose text is a label. */
const LABEL_ELEMENTS = new Set(['button', 'label', 'legend', 'option', 'summary', 'a', 'Link']);

interface Found {
  file: string;
  text: string;
  /** A label or an error message, which must stay plain. */
  plain: boolean;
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

function jsxTagName(node: ts.Node): string | null {
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  return null;
}

function attributeValue(element: ts.JsxElement, name: string): string | null {
  for (const attribute of element.openingElement.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || attribute.name.getText() !== name) continue;
    const init = attribute.initializer;
    if (init && ts.isStringLiteral(init)) return init.text;
  }
  return null;
}

/** Whether the node sits where text must be plain. */
function inPlainContext(node: ts.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isCallExpression(current) && ERROR_CALLS.has(current.expression.getText())) return true;
    if (ts.isPropertyAssignment(current) && PLAIN_KEYS.has(current.name.getText())) return true;
    if (ts.isJsxAttribute(current) && LABEL_ATTRIBUTES.has(current.name.getText())) return true;
    if (ts.isJsxElement(current)) {
      const tag = jsxTagName(current) ?? '';
      if (LABEL_ELEMENTS.has(tag)) return true;
      if (attributeValue(current, 'role') === 'alert') return true;
      if ((attributeValue(current, 'className') ?? '').split(' ').includes('error')) return true;
      // Text in a paragraph is not a label, even inside a form.
      if (tag === 'p') return false;
    }
    if (ts.isFunctionLike(current)) return false;
  }
  return false;
}

function stringsIn(path: string): Found[] {
  const file = relative(WEB, path).split(sep).join('/');
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const wholeFilePlain = PLAIN_FILES.includes(file);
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
      const plain = wholeFilePlain || inPlainContext(node);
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
    expect(text).not.toContain('!');
  });

  it('uses an endearment in fewer than half of the phrases', () => {
    const withOne = phrases.filter(([, text]) => endearmentsIn(text).length > 0);
    expect(withOne.length * 2).toBeLessThan(phrases.length);
  });
});

describe('strings in the web app', () => {
  it('finds the strings to check', () => {
    expect(strings.length).toBeGreaterThan(500);
    expect(strings.some((entry) => entry.plain)).toBe(true);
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
      (entry) => entry.plain && !entry.voiced && plainProblems(entry.text).length,
    );
    expect(show(bad)).toEqual([]);
  });

  it('never put a shared voiced phrase in a label or an error', () => {
    const bad = strings.filter((entry) => entry.plain && entry.voiced);
    expect(show(bad)).toEqual([]);
  });
});

describe('text outside the web app', () => {
  // packages/core and the grocery-sync summaries ("Beryl: …") stay plain.
  const roots = [join(REPO, 'packages/core/src'), join(REPO, 'supabase/functions')];

  it.each(roots)('has no endearments under %s', (root) => {
    const found = sourceFiles(root)
      .flatMap(stringsIn)
      .filter((entry) => endearmentsIn(entry.text).length > 0);
    expect(show(found)).toEqual([]);
  });
});
