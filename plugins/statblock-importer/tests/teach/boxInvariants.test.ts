import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import type { BoxAnswer, BoxBook, BoxedStatblock, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf, learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { partsOfLines, sameGround } from '../../src/textReader/teach/boxes/recordParts';
import { adversary, FACES, LineBook } from '../support/bookLines';

/**
 * What a box may never do, whatever the Book: stand beside a found frame of the same statblock,
 * change with a later box, change or take away a statblock boxed or confirmed before, or leave
 * anything behind once it is taken back.
 */

const NAMES = ['Ash Crawler', 'Glass Moth', 'Tin Shepherd', 'Salt Widow', 'Lantern Eel', 'Brass Heron'];

/** Invented statblocks detection finds, three to a page, and a heading over prose. */
function bestiary(): BoxBook {
  const book = new LineBook();
  NAMES.forEach((name, at) => {
    if (at % 3 === 0) book.page(at / 3);
    adversary(book, name, 1 + (at % 3), 'Bruiser', { difficulty: 11 + at, hp: 5, stress: 2, weapon: 'Claw' }, [['Sudden Grasp', 'It holds what it hits until the scene ends.']]);
  });
  book.line(['A page of travel notes', FACES.heading]).line(['Nobody comes back this way before the frost.', FACES.body]);
  return boxBookOf(book.lines, detectRecords(book.lines));
}

const book = bestiary();

function boxOf(name: string, from = 0, to = 7): BoxedStatblock {
  const start = book.lines.findIndex((line) => line.text === name.toUpperCase());
  return { parts: partsOfLines(book.lines.slice(start + from, start + to + 1)) };
}

const covering = (candidates: readonly Candidate[], statblock: BoxedStatblock): Candidate[] => candidates.filter((candidate) => sameGround(candidate, statblock));
const boxed = (candidates: readonly Candidate[], box: number): Pick<Candidate, 'parts' | 'certainty'>[] => candidates.filter((candidate) => candidate.box === box).map(({ parts, certainty }) => ({ parts, certainty }));

describe('what a box may never do', () => {
  it('keeps a statblock boxed right exactly as it was boxed, in place of any found frame on its ground', () => {
    for (const name of NAMES) {
      const drawn = boxOf(name);
      expect(covering(learnFromBoxes(book, [drawn], []).candidates, drawn)).toEqual([{ ...drawn, box: 0, certainty: 1 }]);
    }
  });

  it('stands once in place of a found frame that runs over it, however sloppily it was boxed', () => {
    for (const name of NAMES) {
      const top = boxOf(name, 0, 3);
      expect(covering(learnFromBoxes(book, [top], []).candidates, boxOf(name)), name).toHaveLength(1);
    }
  });

  it('ends a found frame that ran on over the statblock boxed where that one starts', () => {
    const merged = new LineBook();
    for (const [at, name] of NAMES.entries()) {
      if (at % 3 === 0) merged.page(at / 3);
      adversary(merged, name, 1 + (at % 3), 'Bruiser', { difficulty: 11 + at, hp: 5, stress: 2, weapon: 'Claw' }, [['Sudden Grasp', 'It holds what it hits until the scene ends.']]);
    }
    // The second creature's name is set as plain text, so detection reads it into the first.
    const lines = merged.lines.map((line) => (line.text === 'GLASS MOTH' ? { ...line, look: merged.lines[3]?.look ?? line.look, size: 8 } : line));
    const own = boxBookOf(lines, detectRecords(lines));
    const start = lines.findIndex((line) => line.text === 'GLASS MOTH');
    const moth = { parts: partsOfLines(lines.slice(start, start + 8)) };
    const crawler = { parts: partsOfLines(lines.slice(0, start)) };
    expect(own.detection.records.some((record) => record.nameLines[0] === 0 && record.lines.includes(start))).toBe(true);
    const { candidates } = learnFromBoxes(own, [moth], []);
    expect(covering(candidates, moth)).toEqual([{ ...moth, box: 0, certainty: 1 }]);
    expect(covering(candidates, crawler).map((candidate) => candidate.parts)).toEqual([crawler.parts]);
  });

  it('stands in place of every record detection cut the statblock into', () => {
    const { detection } = book;
    const cut = detection.records.flatMap((record) => {
      const [head, foot] = [record.lines.slice(0, 3), record.lines.slice(3)];
      return [{ ...record, lines: head }, { ...record, id: `${record.id}-foot` as typeof record.id, nameLines: foot.slice(0, 1), lines: foot.slice(1) }];
    });
    const drawn = boxOf('Glass Moth');
    expect(covering(learnFromBoxes({ ...book, detection: { ...detection, records: cut } }, [drawn], []).candidates, drawn)).toEqual([{ ...drawn, box: 0, certainty: 1 }]);
  });

  it('leaves every statblock boxed before as it was when another box is drawn', () => {
    const boxes = NAMES.map((name, at) => boxOf(name, 0, at % 2 ? 7 : 4));
    let before: readonly Candidate[] = [];
    boxes.forEach((_, at) => {
      const { candidates } = learnFromBoxes(book, boxes.slice(0, at + 1), []);
      for (let earlier = 0; earlier < at; earlier++) expect(boxed(candidates, earlier)).toEqual(boxed(before, earlier));
      expect(boxed(candidates, at)).toHaveLength(1);
      before = candidates;
    });
  });

  it('keeps a statblock the user confirmed as it was confirmed when another box is drawn', () => {
    const first = learnFromBoxes(book, [boxOf('Ash Crawler')], []);
    const asked = first.next;
    if (!asked) throw new Error('nothing is asked after the first box');
    const yes: BoxAnswer = { candidate: { parts: asked.parts }, verdict: 'yes' };
    const other = NAMES.map((name) => boxOf(name)).find((box) => !sameGround(box, asked) && !sameGround(box, boxOf('Ash Crawler')));
    if (!other) throw new Error('no other statblock is left to box');
    expect(covering(learnFromBoxes(book, [boxOf('Ash Crawler'), other], [yes]).candidates, asked)).toEqual([{ parts: asked.parts, certainty: 1 }]);
  });

  it('gives what it gave before a box, once that box is taken back', () => {
    const [one, two] = [boxOf('Glass Moth', 0, 4), boxOf('Lantern Eel')];
    const before = learnFromBoxes(book, [one], []);
    learnFromBoxes(book, [one, two], []);
    expect(learnFromBoxes(book, [one], [])).toEqual(before);
    expect(learnFromBoxes(book, [], []).candidates.some((candidate) => candidate.certainty === 1)).toBe(false);
  });
});
