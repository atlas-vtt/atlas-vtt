import { describe, expect, it } from 'vitest';
import type { BookLine } from '../../src/detect/detectTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import { framesOf, framesOfBoxes } from '../../src/textReader/teach/boxes/boxFrame';
import { linesInside } from '../../src/textReader/teach/boxes/boxedRecords';
import type { BoxBook, BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { FACES, LineBook } from '../support/bookLines';

/** An invented creature of five lines: name, kind, two stat lines and what it does. */
function creature(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.name])
    .line(['Small swamp thing, wary', FACES.tier])
    .line(['Health:', FACES.label], [` ${hp} `, FACES.body], ['Courage:', FACES.label], [' 7', FACES.body])
    .line(['Armour:', FACES.label], [' 2 ', FACES.body], ['Speed:', FACES.label], [' 9', FACES.body])
    .line(['Habit:', FACES.label], [' Bites twice when cornered.', FACES.body])
    .gap(12);
}

function prose(book: LineBook): void {
  book.line(['The path is wet and nobody keeps it, and those', FACES.body]).line(['who walk it walk alone until the bridge.', FACES.body]).gap(12);
}

function bestiary(): BoxBook {
  const book = new LineBook();
  prose(book);
  for (const [at, name] of ['Marsh Goblin', 'Reed Wraith', 'Bog Troll'].entries()) creature(book, name, 6 + at);
  book.page(1);
  for (const [at, name] of ['Mud Hound', 'Fen Witch'].entries()) creature(book, name, 9 + at);
  prose(book);
  return boxBookOf(book.lines, detectRecords(book.lines));
}

function linesOf(book: BoxBook, name: string): BookLine[] {
  const start = book.lines.findIndex((line) => line.text === name);
  return book.lines.slice(start, start + 5);
}

/** A box round `lines`, its top and foot moved by so many points. */
function around(lines: readonly BookLine[], up = 4, down = 4, side = 4): BoxedStatblock {
  const rects = lines.map((line) => line.bbox);
  return { parts: [{ page: lines[0]?.page ?? 0, rect: [Math.min(...rects.map((rect) => rect[0])) - side, Math.min(...rects.map((rect) => rect[1])) - up, Math.max(...rects.map((rect) => rect[2])) + side, Math.max(...rects.map((rect) => rect[3])) + down] }] };
}

const textsOf = (book: BoxBook, frame: BoxedStatblock | undefined): string[] => (frame ? linesInside(book.lines, frame).map((line) => line.text) : []);

describe('framesOf', () => {
  const book = bestiary();
  const wraith = linesOf(book, 'Reed Wraith');
  const whole = wraith.map((line) => line.text);

  it('leaves a box that holds just the statblock as it was drawn, to the point', () => {
    const drawn = around(wraith);
    expect(framesOf(book, drawn)).toEqual([drawn]);
  });

  it.each([
    ['cut at its foot', around(wraith, 4, -14)],
    ['cut through its name', around(wraith, -8, 4)],
    ['drawn over the last line of the statblock above', around(wraith, 24, 4)],
    ['drawn over the name of the statblock below', around(wraith, 4, 28)],
    ['drawn narrower than its lines', around(wraith, 4, 4, -20)],
    ['holding the top of it alone', around(wraith.slice(0, 3), 4, -2)],
  ])('frames the statblock exactly from a box %s', (_how, drawn) => {
    const frames = framesOf(book, drawn);
    expect(frames).toHaveLength(1);
    expect(textsOf(book, frames[0])).toEqual(whole);
  });

  it('leaves out a line of prose above the name', () => {
    const goblin = linesOf(book, 'Marsh Goblin');
    const line = book.lines[(goblin[0]?.index ?? 0) - 1];
    const frames = framesOf(book, around([...(line ? [line] : []), ...goblin]));
    expect(textsOf(book, frames[0])).toEqual(goblin.map((each) => each.text));
  });

  it('keeps a name over its second line, which alone stands near the stats', () => {
    const lines = new LineBook();
    for (const [at, name] of ['Marsh Goblin', 'Reed Wraith', 'Bog Troll', 'Mud Hound'].entries()) {
      lines.page(at).line([name, { ...FACES.name, size: 18 }]).gap(8).line([`Terror of the ${name.split(' ')[0]}`, FACES.name]);
      for (let row = 0; row < 13; row++) lines.line(['nobody has told of it twice and lived to be old', FACES.lede]);
      lines.line(['Health:', FACES.label], [` ${6 + at} `, FACES.body], ['Courage:', FACES.label], [' 7', FACES.body]);
    }
    const own = boxBookOf(lines.lines, detectRecords(lines.lines));
    const troll = own.lines.filter((line) => line.page === 2);
    expect(troll[0]?.text).toBe('Bog Troll');
    expect(textsOf(own, framesOf(own, around(troll))[0])).toEqual(troll.map((line) => line.text));
  });

  it('gives each statblock of a box drawn over two', () => {
    const troll = linesOf(book, 'Bog Troll');
    expect(framesOf(book, around([...wraith, ...troll])).map((frame) => textsOf(book, frame))).toEqual([whole, troll.map((line) => line.text)]);
  });
});

describe('framesOfBoxes', () => {
  const book = bestiary();
  const drawn = ['Marsh Goblin', 'Reed Wraith', 'Fen Witch'].map((name) => around(linesOf(book, name), 14, 20));

  it('frames every box as it framed it before the next was drawn', () => {
    const all = framesOfBoxes(book, drawn);
    expect(all.map((frame) => frame.box)).toEqual([0, 1, 2]);
    expect(framesOfBoxes(book, drawn.slice(0, 2))).toEqual(all.slice(0, 2));
    expect(framesOfBoxes(book, drawn.slice(0, 1))).toEqual(all.slice(0, 1));
  });

  it('takes no line an earlier statblock holds, where the box alone would not tell whose it is', () => {
    const lines = new LineBook();
    creature(lines, 'Marsh Goblin', 6);
    // No name a heading could have: only the statblock boxed before tells where this one starts.
    creature(lines, 'What waits, and waits, and is not named.', 8);
    const own = boxBookOf(lines.lines, detectRecords(lines.lines));
    const goblin = around(own.lines.slice(0, 5));
    const nameless = around(own.lines.slice(4, 10));
    expect(textsOf(own, framesOf(own, nameless)[0])).toContain('Habit: Bites twice when cornered.');
    const [first, second] = framesOfBoxes(own, [goblin, nameless]);
    expect(textsOf(own, first)).toEqual(own.lines.slice(0, 5).map((line) => line.text));
    expect(linesInside(own.lines, second ?? nameless).map((line) => line.index)).toEqual([5, 6, 7, 8, 9]);
  });
});
