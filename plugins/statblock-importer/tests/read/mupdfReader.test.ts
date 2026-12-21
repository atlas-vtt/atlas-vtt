import { describe, expect, it } from 'vitest';
import type { Font, StructuredText } from 'mupdf';
import { userRectOf } from '../../src/read/readerGeometry';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { walkReaderLines } from '../../src/source/mupdfReader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { PdfSource } from '../../src/source/PdfSource';
import { makeReaderBook, READER_URL, type ReaderBookFacts } from '../fixtures/pdf/makeReaderBook';
import { sha256 } from '../support/syntheticBook';

async function open(): Promise<{ source: PdfSource; facts: ReaderBookFacts }> {
  const [{ mupdf }, { bytes, facts }] = await Promise.all([loadMupdf(), makeReaderBook()]);
  const outcome = openMupdf(mupdf, { bytes, sha256: sha256(bytes) });
  if (outcome.kind !== 'opened') throw new Error(`The reader's book did not open: ${outcome.kind}`);
  return { source: outcome.source, facts };
}

describe('a page as the reader reads it with MuPDF', () => {
  it('holds the page\'s text line by line, a box per character, counted over the page', async () => {
    const { source, facts } = await open();
    const { lines } = source.readerPage(0);
    expect(lines[0]?.text).toBe(facts.firstLine);
    expect(lines.map((line) => line.boxes.length)).toEqual(lines.map((line) => line.text.length * 4));
    expect(lines[1]?.first).toBe(facts.firstLine.length);
    expect(lines[0]?.dir).toEqual([1, 0]);
    // The first character stands at the text's baseline origin, 72 points in, below 92 points from the top.
    expect(lines[0]?.boxes.slice(0, 1)).toEqual([72]);
    expect(lines[0]?.box[3]).toBeGreaterThan(92);
    source.close();
  });

  it('resolves a link to a page and its height in page space, and keeps a web address', async () => {
    const { source, facts } = await open();
    const { links } = source.readerPage(0);
    const toPage = source.readerPage(0).toPage;
    expect(links.map((link) => link.target)).toEqual([{ kind: 'page', page: facts.pageLink.page, top: 792 - facts.pageLink.top }, { kind: 'url', url: READER_URL }]);
    const first = links[0];
    expect(toPage && first ? userRectOf(first.rect, toPage) : null).toEqual([...facts.pageLink.rect]);
    source.close();
  });

  it('gives a page whose boxes do not start at the origin its own matrix from user space', async () => {
    const { source, facts } = await open();
    const page = source.readerPage(facts.shifted.page);
    expect(page.toPage).toEqual([1, 0, 0, -1, -facts.shifted.cropBox[0], facts.shifted.cropBox[3]]);
    const line = page.lines.find((each) => each.text === facts.shifted.text);
    const user = line && page.toPage ? userRectOf(line.box, page.toPage) : null;
    // The text's baseline origin lies inside its line's box in user space.
    expect(user?.[0]).toBe(facts.shifted.baseline[0]);
    expect((user?.[1] ?? 0) <= facts.shifted.baseline[1] && facts.shifted.baseline[1] <= (user?.[3] ?? 0)).toBe(true);
    source.close();
  });

  it('reads the outline nested, each entry with the height it leads to', async () => {
    const { source } = await open();
    expect(source.info().outline).toEqual([
      { title: 'First chapter', page: 0, top: 0, children: [{ title: 'The target', page: 2, top: 292, children: [] }] },
      { title: 'Second chapter', page: 1, top: 9, children: [] },
    ]);
    source.close();
  });

  it('clamps oversized FontBBox quads back around the baseline origin using font size', () => {
    const font = { destroy: (): void => undefined } as unknown as Font;
    const fakeStext = {
      walk(visitor: {
        beginLine: (bbox: [number, number, number, number], wmode: number, dir: [number, number]) => void;
        onChar: (char: string, origin: [number, number], font: Font, size: number, quad: [number, number, number, number, number, number, number, number]) => void;
        endLine: () => void;
      }): void {
        // An embedded font whose FontBBox stretches 55.8 pt tall for 10 pt text at baseline y=48.7.
        visitor.beginLine([63, 17.5, 74, 73.3], 0, [1, 0]);
        visitor.onChar('o', [63, 48.7], font, 10, [63, 17.5, 68.3, 17.5, 63, 73.3, 68.3, 73.3]);
        visitor.onChar('r', [68.3, 48.7], font, 10, [68.3, 17.5, 74, 17.5, 68.3, 73.3, 74, 73.3]);
        visitor.endLine();
      },
    } as unknown as StructuredText;
    const [line] = walkReaderLines(fakeStext);
    expect(line?.text).toBe('or');
    const height = (line?.box[3] ?? 0) - (line?.box[1] ?? 0);
    expect(height).toBeCloseTo(12.5);
    expect(line?.box[1]).toBeCloseTo(39.2);
    expect(line?.box[3]).toBeCloseTo(51.7);
  });
});
