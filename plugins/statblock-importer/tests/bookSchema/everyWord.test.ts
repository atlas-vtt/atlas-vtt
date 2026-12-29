import { describe, expect, it } from 'vitest';
import { bookTemplates } from '../../src/bookSchema/bookTemplates';
import type { Draft } from '../../src/bookSchema/drafts';
import { withEveryWord } from '../../src/bookSchema/everyWord';
import { frameRows, wordsOf, type Row, type Word } from '../../src/bookSchema/frameWords';
import { textOf } from '../../src/bookSchema/printedLines';
import type { SchemaBlock, SchemaItem } from '../../src/bookSchema/schemaTypes';
import { unshown } from '../../src/bookSchema/sheetWords';
import { noGlyphs, plain, printed } from './printedPage';

const rowsOf = (...lines: readonly string[]): Row[] => frameRows([printed(lines.map((text, at) => ({ x: 50, y: 50 + at * 14, runs: [plain(text)] }))).map((line) => wordsOf(line, noGlyphs))]);
const draft = (value: readonly Word[]): Draft => ({ kind: 'text', label: [], value: [...value], heading: null });
const texts = (drafts: readonly Draft[]): string[] => drafts.map((each) => textOf([...each.label, ...each.value]));

describe('the words of a frame', () => {
  const rows = rowsOf('Hits nine', 'Moves like the wind', 'Bites hard');
  const [first = [], second = [], third = []] = rows.map((row) => row.words);

  it('come back where they are printed if the cutting lost them', () => {
    expect(texts(withEveryWord(rows, [draft(first), draft(third)]))).toEqual(['Hits nine', 'Moves like the wind', 'Bites hard']);
  });

  it('stand in one draft where the cutting gave them to two', () => {
    expect(texts(withEveryWord(rows, [draft(first), draft([...second, ...first]), draft(third)]))).toEqual(['Hits nine', 'Moves like the wind', 'Bites hard']);
  });

  it('are one word where the page draws one twice', () => {
    const lines = printed([{ x: 50, y: 50, runs: [plain('Weakness')] }, { x: 50, y: 50.2, runs: [plain('Weak')] }]);
    expect(frameRows([lines.map((line) => wordsOf(line, noGlyphs))]).map((row) => textOf(row.words))).toEqual(['Weakness']);
  });
});

describe('the sheet', () => {
  const item = (facts: Partial<SchemaItem> & Pick<SchemaItem, 'kind' | 'property' | 'value'>): SchemaItem => ({ label: null, parts: [], heading: null, doubt: null, places: [], numbers: [], ...facts });
  const block = (...items: readonly SchemaItem[]): SchemaBlock => ({ items: [item({ kind: 'name', property: 'name', value: 'Marsh Hound' }), ...items] });
  const table = (...lines: readonly [string, string][]): SchemaBlock => block(
    item({ kind: 'heading', property: 'columns:score', table: 'score', label: 'Score', value: 'Mod Save Mod Save' }),
    ...lines.map(([label, value]) => item({ kind: 'entry', property: 'entries:score', table: 'score', label, value })),
  );

  it('shows the names over a table whose lines cannot say them', () => {
    const made = bookTemplates('Book', [table(['Brawn', '8 -1 Speed 15 +2']), table(['Brawn', '9 -1 Speed 12 +1'])], {}, () => 0.5);
    const said = JSON.stringify([made.templates[0]?.layout, made.statblocks[0]?.fields]);
    expect(said).toContain('Mod Save Mod Save');
  });

  it('owes nothing once it is made', () => {
    const blocks = [table(['Brawn', '8 -1 Speed 15 +2']), block(item({ kind: 'value', property: 'label:hits', label: 'Hits', value: '9' }))];
    const made = bookTemplates('Book', blocks, {}, () => 0.5);
    for (const [at, own] of made.statblocks.entries()) {
      const template = made.templates[own.template];
      expect(template && blocks[at] && [...unshown(blocks[at], template, own.fields, new Map([['label:hits', 'Hits']]))].map((each) => each.kind)).toEqual([]);
    }
  });
});
