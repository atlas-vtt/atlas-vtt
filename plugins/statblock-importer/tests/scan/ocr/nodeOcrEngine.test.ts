import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OcrReader } from '../../../src/scan/ocr/ocrTypes';
import { crop } from '../../../src/scan/pixels/crop';
import type { GrayImage, OcrLine, OcrWord } from '../../../src/scan/scanTypes';
import { createNodeOcrEngine } from './nodeOcrEngine';
import { fixturePicture } from './pgm';

/**
 * The plugin's recogniser (the same Tesseract build and language model, started under Node) on two
 * bands of a statblock, rendered at the scan reader's raster width and cleaned as the reader
 * cleans a band. The pictures show the Archmage of the System Reference Document 5.2.1 by Wizards
 * of the Coast LLC (https://www.dndbeyond.com/srd), licensed under CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/legalcode).
 */

/** Room around a word for a second look: Tesseract reads a line badly that touches the picture's edge. */
const MARGIN = 12;

function around(image: GrayImage, line: OcrLine, word: OcrWord): GrayImage {
  return crop(image, {
    x0: Math.max(0, word.x0 - MARGIN),
    y0: Math.max(0, line.y0 - MARGIN),
    x1: Math.min(image.width, word.x1 + MARGIN),
    y1: Math.min(image.height, line.y1 + MARGIN),
  });
}

describe('the recogniser under Node', () => {
  const head = fixturePicture('srd-archmage-head');
  const abilities = fixturePicture('srd-archmage-abilities');
  let engine: OcrReader;

  beforeAll(async () => {
    engine = await createNodeOcrEngine();
  });
  afterAll(() => engine.dispose());

  it('reads a band line by line', async () => {
    const lines = await engine.recognise(head);
    expect(lines.map((line) => line.text)).toEqual([
      'Archmage',
      'Medium or Small Humanoid (Wizard), Neutral',
      'AC 17 Initiative +7 (17)',
      'HP 170 (31d8 + 31)',
      'Speed 30 ft.',
    ]);
  });

  it('gives every word a box inside the picture and its line, and a confidence', async () => {
    for (const image of [head, abilities]) {
      const lines = await engine.recognise(image);
      expect(lines.length).toBeGreaterThan(1);
      for (const line of lines) {
        expect(line.text).toBe(line.words.map((word) => word.text).join(' '));
        expect(line.x0).toBeGreaterThanOrEqual(0);
        expect(line.y0).toBeGreaterThanOrEqual(0);
        expect(line.x1).toBeLessThanOrEqual(image.width);
        expect(line.y1).toBeLessThanOrEqual(image.height);
        expect(line.words.length).toBeGreaterThan(0);
        for (const word of line.words) {
          expect(word.text).not.toBe('');
          expect(word.x0).toBeGreaterThanOrEqual(line.x0);
          expect(word.x1).toBeLessThanOrEqual(line.x1);
          expect(word.y0).toBeGreaterThanOrEqual(line.y0);
          expect(word.y1).toBeLessThanOrEqual(line.y1);
          expect(word.x1).toBeGreaterThan(word.x0);
          expect(word.y1).toBeGreaterThan(word.y0);
          expect(word.confidence).toBeGreaterThanOrEqual(0);
          expect(word.confidence).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it('puts each baseline in its line, further down the page than the one before', async () => {
    const lines = await engine.recognise(head);
    lines.forEach((line, index) => {
      expect(line.baseline).toBeGreaterThan(line.y0);
      expect(line.baseline).toBeLessThanOrEqual(line.y1);
      const before = lines[index - 1];
      if (before) expect(line.baseline).toBeGreaterThan(before.baseline);
    });
    // "Speed 30 ft." has descenders, so its baseline lies above its box's bottom.
    expect(lines.at(-1)?.baseline).toBeLessThan(lines.at(-1)?.y1 ?? 0);
  });

  it('reads the ability table row by row', async () => {
    const lines = await engine.recognise(abilities);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.text).toMatch(/^STR 10 \+0 \+0 Dex 14 \+2 \+2 /i);
    expect(lines[1]?.text).toMatch(/^INT 20 \+5 \+9 Wis /i);
    expect(lines[0]?.words).toHaveLength(11);
    expect(lines[1]?.words).toHaveLength(12);
  });

  it('reads a number again with only the characters a number has', async () => {
    const lines = await engine.recognise(abilities);
    const [first, second] = lines;
    if (!first || !second) throw new Error('The table has two rows.');
    const digits = async (line: OcrLine, index: number): Promise<string> => {
      const word = line.words[index];
      if (!word) throw new Error(`No word ${index}.`);
      return engine.recogniseDigits(around(abilities, line, word));
    };
    // The typeface's 1 is a bare stroke, which the first reading takes for I, l or ].
    expect(await digits(first, 9)).toBe('+1');
    expect(await digits(first, 10)).toBe('+1');
    expect(await digits(second, 5)).toBe('15');
    expect(await digits(second, 9)).toBe('16');
    expect(await digits(second, 3)).toBe('+9');
    // A label has none of those characters.
    expect(await digits(second, 4)).toBe('');
    // The second look leaves the reading of whole bands as it was.
    expect(await engine.recognise(abilities)).toEqual(lines);
  });

  it('reads one line again as a single line', async () => {
    const lines = await engine.recognise(head);
    const speed = lines.at(-1);
    if (!speed) throw new Error('The band has lines.');
    const cut = crop(head, { x0: Math.max(0, speed.x0 - MARGIN), y0: Math.max(0, speed.y0 - MARGIN), x1: Math.min(head.width, speed.x1 + MARGIN), y1: Math.min(head.height, speed.y1 + MARGIN) });
    expect(await engine.recogniseLine(cut)).toBe('Speed 30 ft.');
    // The same picture with only a number's characters: no letter is read.
    expect(await engine.recogniseDigits(cut)).not.toMatch(/[A-Za-ce-z]/);
    // The second look leaves the reading of whole bands as it was.
    expect(await engine.recognise(head)).toEqual(lines);
  });

  it('reads nothing in an empty picture', async () => {
    const blank: GrayImage = { width: 300, height: 120, data: new Uint8Array(300 * 120).fill(255) };
    expect(await engine.recognise(blank)).toEqual([]);
    expect(await engine.recogniseDigits(blank)).toBe('');
    expect(await engine.recogniseLine(blank)).toBe('');
  });

  it('refuses a picture that is not of the size it names', async () => {
    await expect(engine.recognise({ width: 5, height: 5, data: new Uint8Array(3) })).rejects.toThrow('size');
  });
});

describe('a closed recogniser', () => {
  it('refuses every picture', async () => {
    const engine = await createNodeOcrEngine();
    await engine.dispose();
    await engine.dispose();
    const blank: GrayImage = { width: 20, height: 20, data: new Uint8Array(400).fill(255) };
    await expect(engine.recognise(blank)).rejects.toThrow('closed');
    await expect(engine.recogniseDigits(blank)).rejects.toThrow('closed');
    await expect(engine.recogniseLine(blank)).rejects.toThrow('closed');
  });
});
