import { describe, expect, it } from 'vitest';
import { withoutPrintedHeads } from '../../src/detect/printedHeads';
import type { RecordStart } from '../../src/detect/recordStarts';
import { FACES, LineBook } from '../support/bookLines';

/** One record per name: its name line, a stat line holding the labels given with it, and an ability. */
function book(records: readonly (readonly [name: string, statLabels: readonly string[]])[]): { lines: LineBook['lines']; starts: RecordStart[]; labels: string[][] } {
  const lines = new LineBook();
  const starts: RecordStart[] = [];
  const labels: string[][] = [];
  for (const [name, statLabels] of records) {
    starts.push({ line: lines.lines.length, nameLines: [lines.lines.length], labels: new Set(), pass: 1 });
    labels.push([]);
    lines.line([name, FACES.name]);
    labels.push([...statLabels]);
    lines.line(['Stat:', FACES.label], [' 12', FACES.body]);
    labels.push([]);
    lines.line(['Bite.', FACES.entry], [' It bites.', FACES.body]);
  }
  return { lines: lines.lines, starts, labels };
}

const names = (found: readonly RecordStart[], lines: LineBook['lines']): string[] => found.map((start) => lines[start.line]?.text.trim() ?? '');

describe('headings the records print', () => {
  it('starts no record at a title every record repeats over its abilities', () => {
    const { lines, starts, labels } = book(['Ogre', 'Troll', 'Wolf'].flatMap((name) => [[name, ['hp']], ['Actions', []]] as const));
    expect(names(withoutPrintedHeads(lines, starts, labels, () => false), lines)).toEqual(['Ogre', 'Troll', 'Wolf']);
  });

  it('keeps a name several records share where each holds its own hit points', () => {
    const { lines, starts, labels } = book([['Goblin', ['hp']], ['Goblin', ['hp']], ['Goblin', ['hp']]]);
    expect(names(withoutPrintedHeads(lines, starts, labels, () => false), lines)).toEqual(['Goblin', 'Goblin', 'Goblin']);
  });
});
