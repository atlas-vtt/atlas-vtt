import { describe, expect, it } from 'vitest';
import { parseChangelog } from '../../../src/app/updates/notes/changelogText';
import { parseBlocks } from '../../../src/app/updates/notes/markdownBlocks';

/** The longest note the updates window takes. */
const NOTE = 20_000;
const fill = (piece: string): string => piece.repeat(Math.floor(NOTE / piece.length));
const MEGABYTE = 1024 * 1024;

const took = (run: () => void): number => {
  const started = performance.now();
  run();
  return performance.now() - started;
};

/** Notes come from repositories Atlas does not own, so none may hold up Obsidian: reading grows with their length alone. */
describe('reading release notes of any shape', () => {
  it.each([
    ['blank lines in a list', `- a\n${'\n'.repeat(NOTE - 10)}  b`],
    ['tabs in a heading', `# a${'\t'.repeat(NOTE - 10)}x`],
    ['hashes in a heading', `# a${fill(' #')}x`],
    ['underscores that never close', fill('_a ')],
    ['stars that never close', fill('*a ')],
    ['double stars that never close', fill('**a ')],
    ['stars alone', fill('*')],
    ['brackets that never close', fill('[')],
    ['links that never close', fill('[a](')],
    ['code marks', fill('`a``b')],
    ['fences', fill('```\n')],
    ['quotes', fill('> ')],
    ['rules that are none', `${fill('- ')}x`],
    ['addresses', fill('https://.')],
    ['one bullet a line', fill('- a\n')],
    ['bullets and blank lines', fill('- a\n\n\n')],
  ])('%s', (_name, note) => {
    expect(took(() => parseBlocks(note))).toBeLessThan(60);
  });

  it.each([
    ['spaces before a last mark', `## 1.0.0 - a${' '.repeat(MEGABYTE)}!`],
    ['spaces after the version', `## 1.0.0${' '.repeat(MEGABYTE)}!`],
    ['blank lines before the notes', `## 1.0.0${'\n'.repeat(MEGABYTE - 20)}- a`],
    ['many releases', '## 1.0.0\n- a\n'.repeat(70_000)],
  ])('a changelog of a megabyte: %s', (_name, text) => {
    expect(took(() => parseChangelog(text))).toBeLessThan(150);
  });
});
