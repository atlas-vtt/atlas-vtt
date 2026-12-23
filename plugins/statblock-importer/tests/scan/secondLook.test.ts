import { describe, expect, it } from 'vitest';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { GrayImage, ReadContext, Rect, ScanBox, ScanPart } from '../../src/scan/scanTypes';
import { agreedReading, displayPictures, eachReading, headingPictures, lookAgain, lookPictures, lookTaker, type LookAt } from '../../src/scan/secondLook';
import { abilityRow, columnOf, TABLE_HEADING } from './syntheticBox';

/** A statblock's column in which the armour class and one score read as letters. */
function doubtfulColumn(armor = 'I5', score = 'T'): ScanPart {
  return columnOf([
    'MARSH HOUND',
    'Medium Beast, Unaligned',
    `AC ${armor} Initiative +2 (12)`,
    'HP 11 (2d8 + 2)',
    'Speed 40 ft.',
    TABLE_HEADING,
    abilityRow([['STR', '14', '+2', '+2'], ['DEX', '14', '+2', '+2'], ['CON', '12', '+1', '+1']]),
    abilityRow([['INT', '3', '-4', '-4'], ['WIS', score, '+0', '+0'], ['CHA', '6', '-2', '-2']]),
    'Senses Passive Perception 10',
    'CR 1/4 (XP 50; PB +2)',
  ]);
}

function boxOf(...parts: ScanPart[]): ScanBox {
  return { page: 3, rect: { x0: 90, y0: 170, x1: 1010, y1: 900 }, scale: 4, parts };
}

/** The recognised word that reads `text`. */
function wordRect(part: ScanPart, text: string): Rect {
  const word = part.ocr.flatMap((line) => line.words).find((each) => each.text === text);
  if (!word) throw new Error(`no word ${text}`);
  return { x0: word.x0, y0: word.y0, x1: word.x1, y1: word.y1 };
}

/** Looks that read what a table says for each place, and record the places they were asked about. */
function lookingUp(answers: readonly (readonly [Rect, string])[], asked: Rect[] = []): LookAt {
  return (_part, place) => {
    asked.push(place);
    const found = answers.find(([rect]) => JSON.stringify(rect) === JSON.stringify(place));
    return Promise.resolve(found ? found[1] : '');
  };
}

/** What the page says of the statblock while it is scanned: its name in plain text, so no look is asked at the name. */
const PAGE: ReadContext = { pageWords: new Map([['marsh', 2], ['hound', 3]]) };

describe('the pictures a second look is taken of', () => {
  const bandRect: Rect = { x0: 100, y0: 200, x1: 300, y1: 500 };
  const band: GrayImage = { width: 200, height: 300, data: new Uint8Array(200 * 300).map((_, index) => index % 200) };

  it('are three of the place: with little room around it, with much, and drawn twice as large', () => {
    const pictures = lookPictures(band, bandRect, { x0: 150, y0: 300, x1: 190, y1: 330 }).map((picture) => picture());
    expect(pictures.map((picture) => [picture.width, picture.height])).toEqual([[40 + 16, 30 + 16], [40 + 40, 30 + 40], [2 * (40 + 24), 2 * (30 + 24)]]);
    // the band's pixels hold their own x: each picture begins its margin left of the place
    expect(pictures.map((picture) => picture.data[0])).toEqual([150 - 100 - 8, 150 - 100 - 20, 150 - 100 - 12]);
  });

  it('end where the band ends', () => {
    const [narrow, wide] = lookPictures(band, bandRect, { x0: 104, y0: 205, x1: 296, y1: 495 }).map((picture) => picture());
    expect([narrow?.width, narrow?.height]).toEqual([200, 300]);
    expect([wide?.width, wide?.height]).toEqual([200, 300]);
  });
});

describe('the pictures of display type and of a heading', () => {
  const bandRect: Rect = { x0: 100, y0: 200, x1: 500, y1: 500 };
  // a white band with a heading's "letters" and, eight rows under them, a rule across it
  const band: GrayImage = { width: 400, height: 300, data: new Uint8Array(400 * 300).fill(255) };
  for (let y = 100; y < 120; y++) band.data.fill(0, y * 400 + 10, y * 400 + 120);
  for (let y = 128; y < 130; y++) band.data.fill(0, y * 400, y * 400 + 400);
  const place: Rect = { x0: 100, y0: 298, x1: 500, y1: 322 };

  it('are drawn twice as large with little room and with much, and once at their own size', () => {
    const pictures = displayPictures(band, bandRect, place).map((picture) => picture());
    expect(pictures.map((picture) => [picture.width, picture.height])).toEqual([[800, 2 * (24 + 16)], [800, 2 * (24 + 40)], [400, 24 + 16]]);
  });

  it('end above the rule a heading stands on', () => {
    const pictures = headingPictures(band, bandRect, place).map((picture) => picture());
    // the rule lies 30 rows below the place's top; each picture ends two rows above it, whatever room it began with
    expect(pictures.map((picture) => [picture.width, picture.height])).toEqual([[800, 2 * (8 + 30 - 2)], [800, 2 * (20 + 30 - 2)], [400, 8 + 30 - 2]]);
    expect(pictures.every((picture) => picture.data.some((value) => value < 128))).toBe(true);
  });
});

describe('what each picture of a place reads', () => {
  const pictures = [8, 20, 12].map((size) => (): GrayImage => ({ width: size, height: 1, data: new Uint8Array(size) }));
  const reading = (texts: readonly string[], seen: number[] = []) => (picture: GrayImage): Promise<string> => {
    seen.push(picture.width);
    return Promise.resolve(texts[[8, 20, 12].indexOf(picture.width)] ?? '');
  };

  it('is the first two readings where they are alike, one a line', async () => {
    const seen: number[] = [];
    expect(await eachReading(pictures, reading(['in the  hound\u2019s space', ' in the hound\u2019s space ', 'unread'], seen))).toBe('in the hound\u2019s space\nin the hound\u2019s space');
    expect(seen).toEqual([8, 20]);
  });

  it('is all three where the first two differ', async () => {
    expect(await eachReading(pictures, reading(['on-its turn', 'on its turn', 'on its turn']))).toBe('on-its turn\non its turn\non its turn');
  });

  it('is nothing where no picture reads anything', async () => {
    expect(await eachReading(pictures, reading(['', '', '']))).toBe('');
  });
});

describe('second looks taken with a recogniser', () => {
  const rect: Rect = { x0: 100, y0: 200, x1: 300, y1: 500 };
  const part: ScanPart = { role: 'column', rect, ocr: [], layer: [] };
  const image: GrayImage = { width: 200, height: 300, data: new Uint8Array(200 * 300).fill(255) };
  const raw: GrayImage = { width: 200, height: 300, data: new Uint8Array(200 * 300).fill(90) };
  const place: Rect = { x0: 150, y0: 300, x1: 190, y1: 330 };
  /** A recogniser that says what it was asked and whether the picture was the cleaned one or the one as scanned. */
  const engine = {
    recognise: (): Promise<never[]> => Promise.resolve([]),
    recogniseDigits: (picture: GrayImage): Promise<string> => Promise.resolve(`digits ${picture.data[0]}`),
    recogniseLine: (picture: GrayImage): Promise<string> => Promise.resolve(`line ${picture.data[0]} ${picture.width}`),
  };
  const bandOf = (): { image: GrayImage; raw: GrayImage } => ({ image, raw });

  it('reads a number with only a number\u2019s characters, and what two pictures agree on', async () => {
    expect(await lookTaker(engine, bandOf)?.(part, place)).toBe('digits 255');
  });

  it('reads text as a single line, in each picture: running text at its own size, display type twice as large', async () => {
    const take = lookTaker(engine, bandOf);
    expect(await take?.(part, { ...place, kind: 'line' })).toBe(`line 255 ${40 + 16}\nline 255 ${40 + 40}\nline 255 ${2 * (40 + 24)}`);
    expect(await take?.(part, { ...place, kind: 'name' })).toBe(`line 255 ${2 * (40 + 16)}\nline 255 ${2 * (40 + 40)}\nline 255 ${40 + 16}`);
    expect((await take?.(part, { ...place, kind: 'heading' }))?.split('\n')).toHaveLength(3);
  });

  it('reads a look at the band as scanned from that picture', async () => {
    expect(await lookTaker(engine, bandOf)?.(part, { ...place, kind: 'raw' })).toMatch(/^line 90 /);
  });

  it('reads nothing of text with a recogniser that reads no single lines, and takes no looks with one that reads no numbers alone', async () => {
    const { recogniseLine: _line, ...numbersOnly } = engine;
    expect(await lookTaker(numbersOnly, bandOf)?.(part, { ...place, kind: 'line' })).toBe('');
    expect(lookTaker({ recognise: engine.recognise }, bandOf)).toBeNull();
  });

  it('reads nothing in a band it has no picture of', async () => {
    expect(await lookTaker(engine, () => undefined)?.(part, place)).toBe('');
  });
});

describe('what the pictures of a place agree on', () => {
  const pictures = [8, 20, 12].map((size) => (): GrayImage => ({ width: size, height: 1, data: new Uint8Array(size) }));
  /** A recogniser that reads these texts in the three pictures, and counts the pictures it was given. */
  const reading = (texts: readonly string[], seen: number[] = []) => (picture: GrayImage): Promise<string> => {
    seen.push(picture.width);
    return Promise.resolve(texts[[8, 20, 12].indexOf(picture.width)] ?? '');
  };

  it('is what the first two read alike, and the third is not asked', async () => {
    const seen: number[] = [];
    expect(await agreedReading(pictures, reading(['11', '11', '1'], seen))).toBe('11');
    expect(seen).toEqual([8, 20]);
  });

  it('is what the third reads like one of the first two', async () => {
    expect(await agreedReading(pictures, reading(['1', '11', '11']))).toBe('11');
    expect(await agreedReading(pictures, reading(['29', '9', '29']))).toBe('29');
  });

  it('takes readings that differ only in their spacing for the same, and hands out the later one', async () => {
    expect(await agreedReading(pictures, reading(['+7(17)', ' +7 (17) ', '']))).toBe('+7 (17)');
  });

  it('is nothing where no two pictures read the same, or none reads anything', async () => {
    expect(await agreedReading(pictures, reading(['1', '11', '17']))).toBe('');
    expect(await agreedReading(pictures, reading(['', '', '11']))).toBe('');
  });
});

describe('looking again at what a box left in doubt', () => {
  it('asks about nothing, and hands the box back as it is, where its reading is sure', async () => {
    const asked: Rect[] = [];
    const box = boxOf(doubtfulColumn('15', '11'));
    expect(await lookAgain(box, lookingUp([], asked), PAGE)).toBe(box);
    expect(asked).toEqual([]);
  });

  it('looks at the armour class and at each number of the doubtful cell, and keeps what was read on the part', async () => {
    const part = doubtfulColumn();
    const asked: Rect[] = [];
    const answers: [Rect, string][] = [[wordRect(part, 'I5'), '15'], [wordRect(part, 'T'), ' 11 ']];
    const box = await lookAgain(boxOf(part), lookingUp(answers, asked), PAGE);
    // the armour class, then the cell's score, modifier and save
    expect(asked).toHaveLength(4);
    expect(asked.slice(0, 2)).toEqual([wordRect(part, 'I5'), wordRect(part, 'T')]);
    expect(box.parts[0]?.looks).toEqual([
      { rect: wordRect(part, 'I5'), text: '15' },
      { rect: wordRect(part, 'T'), text: '11' },
      { rect: asked[2], text: '' },
      { rect: asked[3], text: '' },
    ]);
    expect(box.parts[0]?.ocr).toBe(part.ocr);
  });

  it('leaves a box that reads again without doubt and asks for no more', async () => {
    const part = doubtfulColumn();
    const before = readStatblock([part], PAGE);
    expect(before.flags).toEqual(['ac-doubtful', 'WIS:doubtful']);
    expect(before.wanted).toHaveLength(4);
    const answers = before.wanted.map((place, index): [Rect, string] => [place, ['15', '11', '+0', '+0'][index] ?? '']);
    const after = readStatblock((await lookAgain(boxOf(part), lookingUp(answers), PAGE)).parts, PAGE);
    expect(after.flags).toEqual([]);
    expect(after.wanted).toEqual([]);
    expect(after.fields).toMatchObject({ ac: 15, stats: [14, 14, 12, 3, 11, 6] });
  });

  it('does not ask twice about a place where nothing was read', async () => {
    const asked: Rect[] = [];
    const box = await lookAgain(boxOf(doubtfulColumn()), lookingUp([], asked), PAGE);
    expect(asked).toHaveLength(4);
    expect(box.parts[0]?.looks?.map((look) => look.text)).toEqual(['', '', '', '']);
    expect(readStatblock(box.parts, PAGE).flags).toEqual(['ac-doubtful', 'WIS:doubtful']);
    expect(await lookAgain(box, lookingUp([], asked), PAGE)).toBe(box);
    expect(asked).toHaveLength(4);
  });

  it('keeps each look on the part its place lies in', async () => {
    const first = doubtfulColumn('15', '11');
    const second: ScanPart = { ...doubtfulColumn(), rect: { x0: 1100, y0: 180, x1: 2000, y1: 900 }, ocr: [] };
    const moved: ScanPart = { ...first, ocr: first.ocr.map((line) => (line.text.startsWith('AC') ? { ...line, text: 'AC I5 Initiative +2 (12)', words: line.words.map((word) => (word.text === '15' ? { ...word, text: 'I5' } : word)) } : line)) };
    const box = await lookAgain(boxOf(moved, second), lookingUp([]), PAGE);
    expect(box.parts.map((part) => part.looks?.length)).toEqual([1, undefined]);
  });

  it('asks about the name where the page does not spell it, and keeps the look with its kind', async () => {
    const part = doubtfulColumn('15', '11');
    const asked: Rect[] = [];
    const lookAt: LookAt = (_part, place) => {
      asked.push(place);
      return Promise.resolve('MARSH HOUND\nMARSH HOUND');
    };
    const box = await lookAgain(boxOf(part), lookAt);
    // two words of five letters, 14 pixels a letter and as much between them
    const name = { x0: 100, y0: 200, x1: 100 + 11 * 14, y1: 230 };
    expect(asked).toEqual([{ ...name, kind: 'name' }]);
    expect(box.parts[0]?.looks).toEqual([{ rect: name, text: 'MARSH HOUND\nMARSH HOUND', kind: 'name' }]);
    expect(readStatblock(box.parts).wanted).toEqual([]);
  });
});
