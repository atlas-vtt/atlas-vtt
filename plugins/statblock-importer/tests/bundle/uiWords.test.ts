import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { UNLICENSED_NAMES } from '../support/unlicensedNames';

/**
 * The importer says what it does: it reads, finds and matches by rules. No string it shows may
 * call it learning, training, AI, smart, intelligent or magic (plan §4.3).
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FORBIDDEN = [/\blearn\w*/i, /\btrain\w*/i, /\bsmart\w*/i, /\bintelligen\w*/i, /\bmagic\w*/i, /\bAI\b/];
/** Keys of statblock fields are data, never shown: the 5E template's key of one ability score. */
const FIELD_KEYS = new Set(['intelligence']);

/** Atlas' own statblock model is a copy of Atlas' code and is checked there. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'atlasModel' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [full] : [];
  });
}

/** Every string literal, template piece and JSX text of a file, without module names. */
export function shownStrings(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) found.push(node.text);
    if (ts.isTemplateExpression(node)) found.push(node.head.text, ...node.templateSpans.map((span) => span.literal.text));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('UI strings', () => {
  it('never use the words the importer must not use', () => {
    const files = [path.join(ROOT, 'main.ts'), ...sourceFiles(path.join(ROOT, 'src'))];
    const offending = files.flatMap((file) => shownStrings(file)
      .filter((text) => !FIELD_KEYS.has(text) && FORBIDDEN.some((pattern) => pattern.test(text)))
      .map((text) => `${path.relative(ROOT, file)}: ${text}`));
    expect(offending).toEqual([]);
    expect(files.length).toBeGreaterThan(20);
  });

  it('catches the words in a string', () => {
    expect(FORBIDDEN.some((pattern) => pattern.test('Smart import'))).toBe(true);
    expect(FORBIDDEN.some((pattern) => pattern.test('Uses AI'))).toBe(true);
    expect(FORBIDDEN.some((pattern) => pattern.test('said the plain text'))).toBe(false);
  });
});

describe('source and tests', () => {
  it('name no publisher, game or book without a licence route, in comments either', () => {
    const files = ['main.ts', 'README.md', 'CHANGELOG.md'].map((file) => path.join(ROOT, file))
      .concat(sourceFiles(path.join(ROOT, 'src')), sourceFiles(path.join(ROOT, 'tests')).filter((file) => !file.endsWith('unlicensedNames.ts')));
    const offending = files.flatMap((file) => readFileSync(file, 'utf8').split('\n')
      .flatMap((line, index) => UNLICENSED_NAMES.some((name) => name.test(line)) ? [`${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`] : []));
    expect(offending).toEqual([]);
  });
});
