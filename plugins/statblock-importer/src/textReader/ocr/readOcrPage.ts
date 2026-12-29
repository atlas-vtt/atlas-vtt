import { levels } from '../../scan/pixels/levels';
import { wordInk } from '../../scan/pixels/wordInk';
import { wordSlant } from '../../scan/pixels/wordSlant';
import { OCR_RASTER_WIDTH } from '../../scan/scanBook';
import type { GrayImage, OcrLine, Rect as PixelRect } from '../../scan/scanTypes';
import { withNumbersChecked, type NumberReader } from './numberLooks';
import type { OcrTextLine, OcrTextPage, OcrTextWord } from './ocrText';

/**
 * One page recognised whole by our own recogniser: drawn at the recogniser's width, levelled as
 * the scan reader levels a box (what shows through from the back of the leaf goes), read
 * with the recogniser finding the columns itself, each word measured in the pixels for its ink, and each number looked at again.
 */

/** What reads a whole page: the plugin's recogniser pool, or one recogniser under Node. */
export interface PageRecogniser extends Partial<NumberReader> {
  recognisePage(image: GrayImage): Promise<OcrLine[]>;
}

/** The page drawn in grey, `width` pixels wide, as the scan reader's pages are (`ScanSource.renderGray`). */
export type PageDrawer = (page: number, width: number) => Promise<GrayImage>;

/** The recogniser's lines in page points, each word with what its pixels tell. */
export function pageLines(lines: readonly OcrLine[], levelled: GrayImage, scale: number): OcrTextLine[] {
  const points = (box: PixelRect): readonly [number, number, number, number] => [box.x0 / scale, box.y0 / scale, box.x1 / scale, box.y1 / scale];
  return lines.flatMap((line): OcrTextLine[] => {
    const words = line.words.map((word): OcrTextWord => {
      const { inked, stroke } = wordInk(levelled, word);
      return { text: word.text, confidence: word.confidence, box: points(word), inked, stroke: stroke / scale, slant: wordSlant(levelled, word) };
    });
    return words.length ? [{ box: points(line), baseline: line.baseline / scale, words }] : [];
  });
}

export async function readOcrPage(page: number, pageWidth: number, draw: PageDrawer, recogniser: PageRecogniser): Promise<OcrTextPage> {
  const levelled = levels(await draw(page, OCR_RASTER_WIDTH));
  const scale = levelled.width / Math.max(1, pageWidth);
  const lines = await recogniser.recognisePage(levelled);
  const read = pageLines(lines, levelled, scale);
  const { recogniseDigits, recogniseLine } = recogniser;
  if (!recogniseDigits || !recogniseLine) return { page, lines: read };
  return { page, lines: await withNumbersChecked(read, levelled, scale, { recogniseDigits: (image) => recogniseDigits.call(recogniser, image), recogniseLine: (image) => recogniseLine.call(recogniser, image) }) };
}
