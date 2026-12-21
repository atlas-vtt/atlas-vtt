import { describe, expect, it } from 'vitest';
import { lettersFrom } from '../../src/textReader/teach/fixes/lineLetters';
import { lineStream } from '../../src/detect/bookPages';
import { analysePage } from '../../src/pipeline/analysePage';
import { EMPTY_CONTEXT } from '../../src/pipeline/analysisTypes';
import { pageGlyphs } from '../../src/pipeline/pageGlyphs';
import type { LabelPair, RecordReading } from '../../src/textReader/align/readingTypes';
import { rawSpansRead } from '../../src/textReader/readTextBook';
import { placeWords } from '../../src/textReader/teach/fixes/draggedWords';
import { pieceAt } from '../../src/textReader/teach/fixes/fixPieces';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import { pageWords } from '../../src/ui/scan/book/pointWords';
import { FACES, LineBook } from '../support/bookLines';
import { dragPage } from '../support/dragPage';
import { HAND_FONTS, handPage } from '../support/handPage';
import { inventedGlyphs } from '../support/inventedGlyphs';
import { CASES, casePage } from './dragCases';

/**
 * Every page the reviews of the place check built: the words a drag took are found where they stand, or nowhere, never
 * at the look-alike the earlier checks took for them.
 */

describe('where the reviews\' dragged words stand', () => {
  it.each(CASES.map((spec) => [spec.name, spec] as const))('%s', async (_name, spec) => {
    const { page, words } = await casePage(spec);
    const place = placeWords({ lines: page.lines, letters: lettersFrom(() => page.glyphs) }, words);
    if ('none' in spec.place) expect(place).toBe(spec.place.none);
    else {
      if (typeof place === 'string') throw new Error(`${spec.name}: no place (${place})`);
      const own = page.lines.find((line) => line.spans.some((span) => place.spans.includes(span.id)));
      const { from } = spec.place;
      expect([place.head.text.slice(place.head.offset).replace(/\s+/g, ' ').trim(), own?.bbox[1]]).toEqual([from, page.lines.find((line) => line.text.endsWith(from))?.bbox[1]]);
    }
  });
});

describe('where honest drags stand', () => {
  const at = (place: ReturnType<typeof placeWords>): string => (typeof place === 'string' ? place : place.head.text.slice(place.head.offset).replace(/\s+/g, ' '));

  it('finds words set apart by a gap the line puts a space in, where the page prints none, and one of the same value twice on a line, either one, but none for a word with a symbol font\'s glyph inside it', async () => {
    const page = await dragPage([
      [{ text: 'Str', font: 'bold' }, { text: '21', gap: 8 }, { text: 'Dex', font: 'bold', gap: 22 }, { text: '14', gap: 8 }],
      [{ text: 'Hit: 12' }, { text: '(2d6 + 5)', gap: 6 }, { text: 'Bludgeoning', font: 'bold', gap: 6 }, { text: 'damage.', gap: 6 }],
      [{ text: '•', font: 'bold' }, { text: 'Holy servants', gap: 6 }],
      [{ text: 'AC 13, touch 13' }],
      [{ text: 'Area 10' }, { text: '×', font: 'symbol' }, { text: '15 ft.' }],
    ]);
    const words = pageWords(page.layer);
    const book = { lines: page.lines, letters: lettersFrom(() => page.glyphs) };
    /** The run of the layer's words with these texts, the `nth` such run on the page. */
    const drag = (texts: readonly string[], nth = 0): ReturnType<typeof placeWords> => {
      const starts = words.flatMap((_word, from) => (texts.every((text, offset) => words[from + offset]?.text === text) ? [from] : []));
      const from = starts[nth] ?? -1;
      return placeWords(book, words.slice(from, from + texts.length).map((word) => ({ ...word, page: 0 })));
    };
    expect([at(drag(['Str', '21'])), at(drag(['(2d6', '+', '5)', 'Bludgeoning'])), at(drag(['•', 'Holy', 'servants']))]).toEqual(['Str 21 Dex 14', '(2d6 + 5) Bludgeoning damage.', '• Holy servants']);
    expect([at(drag(['13,'])), at(drag(['13'], 0))]).toEqual(['13, touch 13', '13']);
    expect(at(drag(['10×15']))).toBe('unsaid');
  });

  it('finds a word beside a glyph the book\'s rules remap, and no place for the remapped glyph the screen shows otherwise', () => {
    const context = { ...EMPTY_CONTEXT, glyphs: [{ font: HAND_FONTS[0]?.name ?? '', space: 'unicode' as const, code: 0xe541, text: '1' }] };
    const content = handPage([{ text: 'Tier \ue541 Guard 13', x: 50, baseline: 100 }]);
    const lines = lineStream([{ analysis: analysePage(content, context), art: [] }]);
    const book = { lines, letters: lettersFrom(() => pageGlyphs(content, context, rawSpansRead(lines, 0))) };
    // The screen boxes a word from the same glyphs: each 5 points wide from x = 50, 8 points over the baseline and 2 under it.
    const word = (text: string, first: number): DraggedWord => ({ text, page: 0, line: 0, rect: [50 + first * 5, 92, 50 + (first + [...text].length) * 5, 102] });
    expect([at(placeWords(book, [word('Tier', 0)])), at(placeWords(book, [word('Guard', 7)])), at(placeWords(book, [word('\ue541', 5)]))]).toEqual(['Tier 1 Guard 13', 'Guard 13', 'spelling']);
  });

  it('says where the words start in the UTF-16 units their line\'s text is searched by, so a label after characters outside the BMP is the one before them', () => {
    const content = handPage([{ text: 'Alertness:', x: 50, baseline: 100, font: 1 }, { text: ' 15 (\u{1F409}\u{1F409}\u{1F409}), TMP 15', x: 100, baseline: 100 }]);
    const lines = lineStream([{ analysis: analysePage(content, EMPTY_CONTEXT), art: [] }]);
    const span = lines[0]?.spans[1]?.id ?? 'p0:s1';
    // The second "15" is the run's characters 15 and 16, each glyph 5 points wide from x = 100.
    const place = placeWords({ lines, letters: lettersFrom(() => pageGlyphs(content, EMPTY_CONTEXT, rawSpansRead(lines, 0))) }, [{ text: '15', page: 0, line: 0, rect: [175, 92, 185, 102] }]);
    if (typeof place === 'string') throw new Error(`no place: ${place}`);
    const pair = (printed: string, value: string, ordinal: number): LabelPair => ({ label: printed.toLowerCase(), printed, value, spans: [span], ordinal, rare: false, beside: ordinal > 0 });
    const reading: RecordReading = { record: 'r', name: 'Mire Toad', nameSpans: [], nameRest: '', slots: [], pairs: [pair('Alertness', '15 (\u{1F409}\u{1F409}\u{1F409}),', 0), pair('TMP', '15', 1)], entries: [], free: [], heads: [], cells: [], columns: [] };
    expect([place.head.text.slice(place.head.offset), pieceAt(reading, place.spans, place.text, place.head)]).toEqual(['15', { kind: 'pair', pair: reading.pairs[1] }]);
  });
});

describe('words on a line with a tall glyph', () => {
  const placeOf = async (lines: Parameters<typeof dragPage>[0], baseline: number): Promise<string> => {
    const page = await dragPage(lines);
    const word = pageWords(page.layer).filter((each) => each.text === '15').sort((a, b) => Math.abs((a.rect[1] + a.rect[3]) / 2 - baseline) - Math.abs((b.rect[1] + b.rect[3]) / 2 - baseline))[0];
    if (!word) throw new Error('the layer sets no "15"');
    const place = placeWords({ lines: page.lines, letters: lettersFrom(() => page.glyphs) }, [{ ...word, page: 0 }]);
    return typeof place === 'string' ? place : place.head.text;
  };

  it('finds them on their own line, not on a line above that prints the same, for a badge set in a column', async () => {
    for (const size of [30, 34]) {
      for (const step of [11, 12, 13, 14]) {
        const lines = [{ baseline: 100, pieces: [{ text: 'Awareness:', font: 'bold' as const }, { text: ' 15' }] }, { baseline: 100 + step, pieces: [{ text: 'Alertness:', font: 'bold' as const }, { text: ' 15' }, { text: '•', font: 'bold' as const, size, x: 130 }] }];
        expect([size, step, await placeOf(lines, 100 + step - 3)]).toEqual([size, step, 'Alertness: 15 •']);
      }
    }
  });

  it('finds a word of glyphs set large, which reaches over the line above, on its own line', async () => {
    const lines = [{ baseline: 100, pieces: [{ text: 'Designed by Ash' }] }, { baseline: 118, pieces: [{ text: 'Rating:', font: 'bold' as const }, { text: '••', font: 'bold' as const, size: 30, gap: 8 }] }];
    const page = await dragPage(lines);
    const word = pageWords(page.layer).find((each) => each.text === '••');
    if (!word) throw new Error('the layer sets no "••"');
    const place = placeWords({ lines: page.lines, letters: lettersFrom(() => page.glyphs) }, [{ ...word, page: 0 }]);
    expect(typeof place === 'string' ? place : place.head.text).toBe('Rating: ••');
  });

  it('finds them where no line stands above', async () => {
    for (const size of [22, 28, 34, 40]) expect([size, await placeOf([{ baseline: 100, pieces: [{ text: 'Alertness:', font: 'bold' }, { text: ' 15' }, { text: '•', font: 'bold', size, gap: 8 }] }], 97)]).toEqual([size, 'Alertness: 15 •']);
  });
});

describe('what a place by letters asks', () => {
  /** Invented lines, each character of a span an equal share of its box: body text 8 points tall, each character 4 points wide from x = 50. */
  const placed = (book: LineBook, words: readonly (readonly [line: number, text: string, top?: number, bottom?: number])[]): ReturnType<typeof placeWords> => {
    const { lines } = book;
    return placeWords({ lines, letters: lettersFrom(inventedGlyphs(lines)) }, words.map(([at, text, top, bottom]) => {
      const line = lines[at];
      const from = line?.text.indexOf(text) ?? -1;
      if (!line || from < 0) throw new Error(`line ${at} prints no "${text}"`);
      return { text, page: 0, line: at, rect: [50 + from * 4, top ?? line.bbox[1], 50 + (from + text.length) * 4, bottom ?? line.bbox[3]] };
    }));
  };
  const twoLines = (gap = 0): LineBook => new LineBook().line(['Str 21 Dex 14', FACES.body]).gap(gap).line(['Dex 21 Str 14', FACES.body]);

  it('finds no place where a word\'s letters stand on two lines set into each other', () => {
    const { lines } = twoLines(-6);
    expect(placed(twoLines(-6), [[0, '21', lines[0]?.bbox[1] ?? 0, lines[1]?.bbox[3] ?? 0]])).toBe('unplaced');
  });

  it('finds no place where a word holds no letter, where the words skip a letter between them, or where their lines do not follow as they do', () => {
    expect(placed(twoLines(), [[0, '21'], [0, '14', 200, 210]])).toBe('unplaced');
    expect(placed(twoLines(), [[0, 'Str'], [0, '14']])).toBe('broken');
    expect(placed(twoLines(), [[0, 'Str'], [1, 'Dex'], [0, '21']])).toBe('out-of-order');
    expect(typeof placed(twoLines(), [[0, 'Str'], [0, '21'], [1, 'Dex']])).toBe('object');
  });
});
