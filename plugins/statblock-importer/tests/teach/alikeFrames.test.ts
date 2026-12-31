import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import { alikeFrames } from '../../src/textReader/teach/boxes/alikeFrames';
import { kindWords, namingWords, setAlike } from '../../src/textReader/teach/boxes/alikeWords';
import { linesInside } from '../../src/textReader/teach/boxes/boxedRecords';
import type { BoxBook, BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook } from '../support/bookLines';

/** An invented creature in a language no word list knows, its stats set as plain text under a line of its own. */
function creature(book: LineBook, name: string, stats: readonly string[], prose = 0, color?: number): void {
  book.line([name, { ...FACES.name, ...(color === undefined ? {} : { color }) }]);
  for (let line = 0; line < prose; line++) book.line(['Un animal que nadie ha visto dos veces.', FACES.lede]);
  for (const stat of stats) book.line([stat, FACES.body]);
  book.gap(30);
}

const STATS = ['Vigor 12', 'Zarpas d6', 'Coraza: 3', 'Paso 9'];

function linesOf(book: BoxBook, name: string, count: number): BoxedStatblock {
  const start = book.lines.findIndex((line) => line.text === name);
  return { parts: partsOfLines(book.lines.slice(start, start + count)) };
}

const found = (book: BoxBook, boxed: readonly BoxedStatblock[]): string[][] => alikeFrames(book, boxed, new Set(boxed.flatMap((each) => linesInside(book.lines, each).map((line) => line.index)))).map((frame) => linesInside(book.lines, frame).map((line) => line.text));

function open(book: LineBook): BoxBook {
  return boxBookOf(book.lines, detectRecords(book.lines));
}

describe('alikeFrames', () => {
  it('finds every statblock made as the boxed one, whatever its name\'s colour, the order of its stats and what it prints besides', () => {
    const book = new LineBook();
    creature(book, 'Lobo de Sal', STATS);
    creature(book, 'Garza Hueca', ['Paso 7', 'Vigor 3', 'Canto: 2', 'Coraza: 1'], 0, 0xffffff);
    book.page(1);
    creature(book, 'Buey de Barro', STATS.slice(0, 3));
    const own = open(book);
    expect(found(own, [linesOf(own, 'Lobo de Sal', 5)])).toEqual([
      ['Garza Hueca', 'Paso 7', 'Vigor 3', 'Canto: 2', 'Coraza: 1'],
      ['Buey de Barro', 'Vigor 12', 'Zarpas d6', 'Coraza: 3'],
    ]);
  });

  it('starts nothing at a heading set as the names are over other text, nor where the words stand far under it', () => {
    const book = new LineBook();
    creature(book, 'Lobo de Sal', STATS);
    book.line(['Sobre los viajes', FACES.name]).line(['Nadie viaja en invierno.', FACES.body]).gap(30);
    creature(book, 'Las bestias', STATS, 9);
    const own = open(book);
    expect(found(own, [linesOf(own, 'Lobo de Sal', 5)])).toEqual([]);
  });

  it('ends as the boxed one ends: before text set otherwise', () => {
    const book = new LineBook();
    creature(book, 'Lobo de Sal', STATS);
    book.line(['Garza Hueca', FACES.name]);
    for (const stat of [...STATS, 'Grito que hiela a quien lo oye', 'hasta el alba.']) book.line([stat, FACES.body]);
    book.line(['Vive en los pantanos.', FACES.lede]);
    const own = open(book);
    expect(found(own, [linesOf(own, 'Lobo de Sal', 5)])).toEqual([['Garza Hueca', ...STATS, 'Grito que hiela a quien lo oye', 'hasta el alba.']]);
  });

  it('goes on at the head of the next page where its own ends with stats missing, but not under a name', () => {
    const book = new LineBook();
    creature(book, 'Lobo de Sal', STATS);
    book.line(['Garza Hueca', FACES.name]).line(['Vigor 3', FACES.body]).line(['Zarpas d4', FACES.body]);
    book.page(1).line(['Coraza: 1', FACES.body]).line(['Paso 7', FACES.body]).gap(30);
    creature(book, 'Buey de Barro', STATS);
    const own = open(book);
    expect(found(own, [linesOf(own, 'Lobo de Sal', 5)])).toEqual([['Garza Hueca', 'Vigor 3', 'Zarpas d4', 'Coraza: 1', 'Paso 7'], ['Buey de Barro', ...STATS]]);
  });
});

describe('the words that tell a kind', () => {
  const line = (text: string, face = FACES.body): BoxBook['lines'][number] => {
    const [only] = new LineBook().line([text, face]).lines;
    if (!only) throw new Error('no line');
    return only;
  };

  it('are the word a line opens with and those before a colon, a figure or a die, and never the creature\'s own name', () => {
    expect([...namingWords(line('Zarpas d6, Cola d4. Puntos: 10'))]).toEqual(['zarpas', 'cola', 'puntos']);
    expect([...namingWords(line('hasta el alba, sin luz.'))]).toEqual([]);
    expect([...namingWords(line('Lobo: Zarpas d6'), true)]).toEqual(['zarpas']);
  });

  it('are those two examples share, once there are enough', () => {
    const lines = [line('Vigor 1')];
    expect([...kindWords(lines, [new Set(['vigor', 'coraza', 'paso', 'canto']), new Set(['vigor', 'coraza', 'paso', 'grito'])])]).toEqual(['vigor', 'coraza', 'paso']);
    expect([...kindWords(lines, [new Set(['vigor', 'canto'])])]).toEqual(['vigor', 'canto']);
  });

  it('take a name fitted to its bar for one of its kind, and a heading of another size for none', () => {
    const [name, fitted, heading] = [13, 12.5, 20].map((size) => line('Lobo de Sal', { ...FACES.name, size }));
    if (!name || !fitted || !heading) throw new Error('three lines');
    expect(setAlike(name, fitted)).toBe(true);
    expect(setAlike(name, heading)).toBe(false);
  });
});
