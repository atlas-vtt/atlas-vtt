import { describe, expect, it } from 'vitest';
import type { BookLine, Detection } from '../../src/detect/detectTypes';
import { boxedRecords } from '../../src/textReader/teach/boxes/boxedRecords';
import type { BoxBook } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { lookAlikes } from '../../src/textReader/teach/boxes/lookAlikes';
import { leadingRun, tailLabels } from '../../src/textReader/teach/boxes/nameTail';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook, type Run } from '../support/bookLines';

const NONE: Detection = {
  records: [], others: [], variants: [],
  labels: { lead: [], beside: [], side: 'after', styles: [] },
  starts: { votes: [], ranked: [], promoted: [] },
};

function only(...runs: readonly Run[]): BookLine {
  const line = new LineBook().line(...runs).lines[0];
  if (!line) throw new Error('one line');
  return line;
}

describe('tailLabels', () => {
  it('takes the labels of a bracketed slot after the name', () => {
    const line = only(['Bog Troll (Large giant) (450 XP)', FACES.name]);
    expect(leadingRun(line)).toBe('Bog Troll');
    expect(tailLabels(line, ['xp'])).toEqual(['xp']);
  });

  it('takes the labels of a run set off past a gap', () => {
    const set = only(['Bog Troll', FACES.name], ['Level 3', FACES.name]);
    const line = { ...set, text: 'Bog Troll Level 3', spans: set.spans.map((span, index) => (index === 1 ? { ...span, bbox: [span.bbox[0] + 120, span.bbox[1], span.bbox[2] + 120, span.bbox[3]] as const } : span)) };
    expect(leadingRun(line)).toBe('Bog Troll');
    expect(tailLabels(line, ['level'])).toEqual(['level']);
  });

  it('takes none where a label stands at the start or in the leading run, or nothing follows the run', () => {
    expect(tailLabels(only(['XP 450 (Bog Troll)', FACES.name]), ['xp'])).toBeNull();
    expect(tailLabels(only(['HP 32 Morale 7', FACES.name]), ['hp', 'morale'])).toBeNull();
    expect(tailLabels(only(['Bog Giant (Large) (450 XP)', FACES.name]), ['xp', 'giant'])).toBeNull();
    expect(tailLabels(only(['Bog Troll', FACES.name]), [])).toBeNull();
  });
});

/** Invented creatures whose name lines print a size and an XP rating after the name, and an XP line set at a label's place. */
function tailedBestiary(): LineBook {
  const book = new LineBook();
  for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32], ['Mud Hound', 9]] as const) {
    if (name === 'Bog Troll') book.page(1);
    book.line([`${name} (Small fey) (${hp * 10} XP)`, FACES.name])
      .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 7', FACES.body])
      .line(['Special:', FACES.label], [' Bites twice when cornered.', FACES.body])
      .gap(12);
  }
  book.line(['XP 900 for the whole marsh', FACES.name])
    .line(['HP:', FACES.label], [' 3 ', FACES.body], ['Morale:', FACES.label], [' 5', FACES.body]);
  return book;
}

/** The book with the label `xp` on every line that prints it, as a book whose ratings recur holds it. */
function withXp(lines: readonly BookLine[]): BoxBook {
  const book = boxBookOf(lines, NONE);
  return { ...book, labels: book.labels.map((own, index) => (/\bXP\b/.test(lines[index]?.text ?? '') ? [...own, 'xp'] : own)) };
}

describe('lookAlikes at names that carry a slot tail', () => {
  it('starts a statblock at a name whose label stands in its tail as the boxed name carries it, never at a line led by the label, each named by its leading run', () => {
    const { lines } = tailedBestiary();
    const book = withXp(lines);
    const boxed = boxedRecords(book.lines, book.labels, book.detection, [{ parts: partsOfLines(lines.slice(0, 3)) }]).flatMap((record) => record ?? []);
    const found = lookAlikes(book, boxed, []);
    expect(found.map((record) => lines[record.nameLines[0] ?? -1]?.text)).toEqual(['Reed Wraith (Small fey) (150 XP)', 'Bog Troll (Small fey) (320 XP)', 'Mud Hound (Small fey) (90 XP)']);
    expect([...boxed, ...found].map((record) => record.name)).toEqual(['Marsh Goblin', 'Reed Wraith', 'Bog Troll', 'Mud Hound']);
  });

  it('starts nothing at such a name where the boxed name holds no label of its own, yet names it by its leading run where its tail holds a label the Book uses', () => {
    const { lines } = tailedBestiary();
    const book = withXp(lines);
    const plain = { ...book, labels: book.labels.map((own, index) => (index === 0 ? [] : own)) };
    const boxed = boxedRecords(plain.lines, plain.labels, plain.detection, [{ parts: partsOfLines(lines.slice(0, 3)) }]).flatMap((record) => record ?? []);
    expect(lookAlikes(plain, boxed, [])).toEqual([]);
    expect(boxed.map((record) => record.name)).toEqual(['Marsh Goblin']);
  });
});
