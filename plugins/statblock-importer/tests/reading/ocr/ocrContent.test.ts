import { describe, expect, it } from 'vitest';
import type { Rect } from '../../../src/geometry/rect';
import { analysePage } from '../../../src/pipeline/analysePage';
import { EMPTY_CONTEXT } from '../../../src/pipeline/analysisTypes';
import type { FontRef, PageContent } from '../../../src/source/pdfTypes';
import { ocrContent } from '../../../src/textReader/ocr/ocrContent';
import type { OcrTextLine, OcrTextPage, OcrTextWord } from '../../../src/textReader/ocr/ocrText';
import { ocrStyles } from '../../../src/textReader/ocr/ocrStyles';


/** Words set left to right from `x`, each `cap` high above the baseline (a short word only `0.68 * cap`). */
function line(x: number, baseline: number, cap: number, texts: readonly string[], stroke = cap * 0.12): OcrTextLine {
  const words: OcrTextWord[] = [];
  let at = x;
  for (const text of texts) {
    const tall = /[A-Z0-9bdfhklt]/.test(text);
    const width = text.length * cap * 0.6;
    words.push({ text, confidence: 90, box: [at, baseline - (tall ? cap : cap * 0.68), at + width, baseline + (/[gjpqy]/.test(text) ? cap * 0.25 : 0)] as Rect, inked: true, stroke, slant: 0 });
    at += width + cap * 0.4;
  }
  return { box: [x, baseline - cap, at, baseline + cap * 0.2], baseline, words };
}

function emptyPage(index: number): PageContent {
  return { index, width: 600, height: 800, fonts: [], spans: [], quads: new Float32Array(), unmapped: [], images: [], vectors: [] };
}

const page: OcrTextPage = {
  page: 0,
  lines: [
    line(50, 100, 10, ['GIANT', 'BEETLE']),
    line(50, 130, 7.1, ['Armour', 'Class', '14']),
    line(50, 145, 6.9, ['Hit', 'Points', '22', 'or', 'so']),
    line(50, 160, 7, ['Speed', '30', 'ft.'], 7 * 0.2),
  ],
};

describe('a page our recogniser read, laid out as a page with text', () => {
  const styles = ocrStyles({ version: 1, pages: [page] });
  const analysis = analysePage(ocrContent(emptyPage(0), page, styles), EMPTY_CONTEXT);
  const styleOf = (text: string): string => {
    const found = analysis.lines.find((each) => each.text.startsWith(text));
    return analysis.spans[found?.spans[0] ?? -1]?.style ?? '';
  };

  it('keeps each recognised line as a line of text in reading order', () => {
    expect(analysis.lines.map((each) => each.text)).toEqual(['GIANT BEETLE', 'Armour Class 14', 'Hit Points 22 or so', 'Speed 30 ft.']);
  });

  it('sets lines whose letters differ by a few hundredths of their height in one look, and a larger heading in another', () => {
    expect(styleOf('Armour').split('|').slice(0, 3)).toEqual(styleOf('Hit').split('|').slice(0, 3));
    expect(styleOf('GIANT').split('|')[1]).not.toBe(styleOf('Armour').split('|')[1]);
  });

  it('tells bold from strokes thicker than the body text has', () => {
    expect(styleOf('Speed').split('|')[3]).toContain('b');
    expect(styleOf('Armour').split('|')[3]).not.toContain('b');
  });

  it('gives every glyph of a span a quad', () => {
    const content = ocrContent(emptyPage(0), page, styles);
    const glyphs = content.spans.reduce((sum, span) => sum + span.text.length, 0);
    expect(content.quads.length).toBe(glyphs * 8);
    expect(content.spans.every((span) => span.charStart * 8 < content.quads.length)).toBe(true);
  });
});

describe('lines our recogniser runs together or splits', () => {
  it('ends a run with the space before the next word, as entry names are joined from their spans', () => {
    const entry = line(50, 130, 7, ['Rend.', 'Melee', 'Attack']);
    const bold = { ...entry, words: entry.words.map((word, index) => (index === 0 ? { ...word, stroke: 7 * 0.25 } : word)) };
    const one: OcrTextPage = { page: 0, lines: [bold, line(50, 145, 7, ['Hit', 'Points', '22', 'or', 'so']), line(50, 160, 7, ['Armour', 'Class', '14'])] };
    const analysis = analysePage(ocrContent(emptyPage(0), one, ocrStyles({ version: 1, pages: [one] })), EMPTY_CONTEXT);
    const first = analysis.lines[0];
    expect(first?.spans.length).toBeGreaterThan(1);
    expect(first?.spans.map((index) => analysis.spans[index]?.text ?? '').join('')).toBe('Rend. Melee Attack');
  });

  it('cuts a line it ran across a column gap into the two columns it spans', () => {
    const left = line(50, 100, 7, ['Speed', '30', 'ft.']);
    const right = line(330, 100, 7, ['Bite.', 'Melee', 'Attack']);
    const across: OcrTextLine = { box: [50, 93, right.box[2], 100], baseline: 100, words: [...left.words, ...right.words] };
    const lines = Array.from({ length: 6 }, (_, at) => {
      const y = 115 + at * 12;
      const l = line(50, y, 7, ['the', 'left', 'column', 'goes', 'on']);
      const r = line(330, y, 7, ['the', 'right', 'column', 'goes', 'on']);
      return { box: [50, y - 7, r.box[2], y] as Rect, baseline: y, words: [...l.words, ...r.words] };
    });
    const two: OcrTextPage = { page: 0, lines: [across, ...lines] };
    const content = ocrContent(emptyPage(0), two, ocrStyles({ version: 1, pages: [two] }));
    expect(content.spans.map((span) => span.text.trim()).filter((text) => text.includes('Speed') || text.includes('Bite'))).toEqual(['Speed 30 ft.', 'Bite. Melee Attack']);
  });
});

describe('italic recognised text', () => {
  it('sets leaning words in an italic face of their own, and a short word only beside them', () => {
    const typeLine = line(50, 130, 7, ['Medium', 'Dragon', 'of', 'Chromatic']);
    const leaning: OcrTextLine = { ...typeLine, words: typeLine.words.map((word) => ({ ...word, slant: 0.15 })) };
    const lone = line(50, 145, 7, ['AC', '17', 'Initiative', '+4']);
    const tilted: OcrTextLine = { ...lone, words: lone.words.map((word, index) => (index === 0 ? { ...word, slant: 0.3 } : word)) };
    const one: OcrTextPage = { page: 0, lines: [leaning, tilted, line(50, 160, 7, ['Hit', 'Points', '22'])] };
    const content = ocrContent(emptyPage(0), one, ocrStyles({ version: 1, pages: [one] }));
    const faceOf = (text: string): FontRef | undefined => content.fonts[content.spans.find((span) => span.text.startsWith(text))?.font ?? -1];
    expect(faceOf('Medium')?.italic).toBe(true);
    expect(faceOf('Medium')?.family).not.toBe(faceOf('Hit')?.family);
    expect(faceOf('AC')?.italic).toBe(false);
  });
});

describe('bold recognised text', () => {
  it('keeps a bold name in one weight where one of its words scans a little thinner', () => {
    const name = line(50, 100, 10, ['BLACK', 'DRAGON', 'WYRMLING'], 10 * 0.2);
    const thinner: OcrTextLine = { ...name, words: name.words.map((word, index) => (index === 0 ? { ...word, stroke: 10 * 0.16 } : word)) };
    const body = Array.from({ length: 4 }, (_, at) => line(50, 130 + at * 15, 7, ['the', 'dragon', 'makes', 'two', 'attacks']));
    const one: OcrTextPage = { page: 0, lines: [thinner, ...body, line(50, 200, 7, ['Rend.', 'Melee', 'Attack'], 7 * 0.2)] };
    const content = ocrContent(emptyPage(0), one, ocrStyles({ version: 1, pages: [one] }));
    expect(content.spans.filter((span) => /BLACK|DRAGON/.test(span.text)).map((span) => span.text)).toEqual(['BLACK DRAGON WYRMLING']);
    expect(content.fonts[content.spans.find((span) => span.text.startsWith('BLACK'))?.font ?? -1]?.bold).toBe(true);
  });
});

describe('texture read as words', () => {
  it('leaves out a word the recogniser doubts that has no dark ink, and keeps a doubted word in ink', () => {
    const stat = line(50, 130, 7, ['HP', '33', 'iol', 'Hone']);
    const read: OcrTextLine = { ...stat, words: stat.words.map((word, index) => (index === 2 ? { ...word, confidence: 40, inked: false } : index === 3 ? { ...word, confidence: 24 } : word)) };
    const one: OcrTextPage = { page: 0, lines: [read] };
    const content = ocrContent(emptyPage(0), one, ocrStyles({ version: 1, pages: [one] }));
    expect(content.spans.map((span) => span.text).join('')).toBe('HP 33 Hone');
  });

  it('leaves out a box border read as a character, however sure the recogniser is', () => {
    const stat = line(50, 130, 7, ['|', 'Rend.', 'Melee', '\\']);
    const one: OcrTextPage = { page: 0, lines: [stat] };
    expect(ocrContent(emptyPage(0), one, ocrStyles({ version: 1, pages: [one] })).spans.map((span) => span.text).join('')).toBe('Rend. Melee');
  });
});
