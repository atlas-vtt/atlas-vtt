import { describe, expect, it } from 'vitest';
import type { GrayImage } from '../../../src/scan/scanTypes';
import { withNumbersChecked, type NumberReader } from '../../../src/textReader/ocr/numberLooks';
import { ocrContent } from '../../../src/textReader/ocr/ocrContent';
import type { OcrTextLine, OcrTextWord } from '../../../src/textReader/ocr/ocrText';
import { ocrStyles } from '../../../src/textReader/ocr/ocrStyles';
import type { PageContent } from '../../../src/source/pdfTypes';

const HEIGHT = 20;
const blank = (): GrayImage => ({ width: 400, height: 60, data: new Uint8Array(400 * 60).fill(255) });
/** A picture with ink in these boxes. */
function inked(...boxes: readonly (readonly [number, number, number, number])[]): GrayImage {
  const image = blank();
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) image.data[y * image.width + x] = 0;
  return image;
}
const word = (text: string, x0: number, confidence = 95): OcrTextWord => ({ text, confidence, box: [x0, 20, x0 + 10 * text.length, 20 + HEIGHT], inked: true, stroke: 1, slant: 0 });
const lineOf = (...words: readonly OcrTextWord[]): OcrTextLine => ({ box: [0, 20, 400, 40], baseline: 38, words });
/** A recogniser that reads the pictures one after the other as `digits` and `lines` say. */
const reads = (digits: readonly string[], lines: readonly string[] = digits): NumberReader => {
  const [ofDigits, ofLines] = [[...digits], [...lines]];
  return { recogniseDigits: () => Promise.resolve(ofDigits.shift() ?? ''), recogniseLine: () => Promise.resolve(ofLines.shift() ?? '') };
};
const unsure = async (line: OcrTextLine, reader: NumberReader, image = blank()): Promise<string[]> => (await withNumbersChecked([line], image, 1, reader)).flatMap(({ words }) => words.flatMap((each) => (each.unsure ? [each.text] : [])));

describe('the second look at a page\u2019s numbers', () => {
  it('bears out a number two of three pictures read alike, and leaves words alone', async () => {
    expect(await unsure(lineOf(word('Armour', 0), word('5/+2', 100, 40)), reads(['5/+2', '5/42', '5 / +2']))).toEqual([]);
  });

  it('marks one the pictures read as another, though the page read it with more confidence than most', async () => {
    expect(await unsure(lineOf(word('5/42', 100, 88)), reads(['5/+2', '5/+2', '5/42']))).toEqual(['5/42']);
    expect(await unsure(lineOf(word('17', 100)), reads(['11', '11', '1'], ['11', 'n', '11']))).toEqual(['17']);
  });

  it('takes a look at the text where a sign for figures alone would be read as one', async () => {
    expect(await unsure(lineOf(word('50%', 100)), reads(['509', '509', '509'], ['50%', '50%', '50%']))).toEqual([]);
  });

  it('marks a number whose sign was not read, and no other for a rule beside it', async () => {
    const eight = ['8', '8', '8'];
    expect(await unsure(lineOf(word('8', 100)), reads(eight), inked([88, 29, 95, 32], [100, 20, 110, 40]))).toEqual(['8']);
    expect(await unsure(lineOf(word('8', 100)), reads(eight), inked([90, 0, 92, 60], [100, 20, 110, 40]))).toEqual([]);
  });

  it('marks dice and figures read as letters, and a short word the recogniser doubts itself', async () => {
    expect(await unsure(lineOf(word('d\u00e9', 100), word('do', 200)), reads(['d6', '6', '']))).toEqual(['d\u00e9']);
    expect(await unsure(lineOf(word('Intellect', 0), word('I', 200)), reads(['1']))).toEqual(['I']);
    expect(await unsure(lineOf(word('I', 0), word('am', 200)), reads(['1']))).toEqual([]);
    expect(await unsure(lineOf(word('NN', 100, 41), word('of', 200, 90)), reads([]))).toEqual(['NN']);
  });

  it('is told of the glyphs the page is read by', () => {
    const lines = [lineOf(word('Armour', 0), { ...word('17', 100), unsure: true })];
    const page: PageContent = { index: 0, width: 400, height: 60, fonts: [], spans: [], quads: new Float32Array(), unmapped: [], images: [], vectors: [] };
    const content = ocrContent(page, { page: 0, lines }, ocrStyles({ version: 0, pages: [{ page: 0, lines }] }));
    const letters = content.spans.flatMap((span) => Array.from(span.text, (char, at) => [char, content.unsure?.has(span.charStart + at) ?? false] as const));
    expect(letters.filter(([, doubted]) => doubted).map(([char]) => char).join('')).toBe('17');
  });
});
