import { attachContinuations, type ScannedFrame } from './continuations';
import { layerWordsIn } from './layerWords';
import { columnsOf } from './pixels/columns';
import { crop } from './pixels/crop';
import { levels } from './pixels/levels';
import type { GrayImage, LayerLine, OcrEngine, OcrLine, Rect, ScanBox, ScanPart } from './scanTypes';
import { lookAgain, lookTaker, type BandPictures, type LookAt } from './secondLook';
import { layerWordCounts, pageContext } from './vocabulary';

/**
 * The frames of one page read into statblock boxes, whoever found them: the scan by their anchors
 * and borders, or the user by drawing one. Each frame's bands are cut from the page's large picture,
 * cleaned and recognised, frames no anchor claimed join the box they continue, and the numbers each
 * box's reading leaves in doubt are looked at again in its bands' pictures.
 */

/** A frame of a page in pixels of the page's large picture; `continuation` marks one no anchor claimed. */
export interface PageFrame {
  readonly rect: Rect;
  readonly continuation: boolean;
}

/** A band of a frame, cut out and cleaned for the recogniser. */
interface CutBand extends Pick<ScanPart, 'role' | 'rect' | 'layer'>, BandPictures {}

/** A frame with its bands cut from the page's picture: the picture itself is needed no longer. */
export interface CutFrame extends PageFrame {
  readonly bands: readonly CutBand[];
}

/** Lines recognised in a cropped band, moved to where the band lies on the page. */
function onPage(lines: readonly OcrLine[], band: Rect): OcrLine[] {
  const moved = <Box extends Rect>(box: Box): Box => ({ ...box, x0: box.x0 + band.x0, x1: box.x1 + band.x0, y0: box.y0 + band.y0, y1: box.y1 + band.y0 });
  return lines.map((line) => ({ ...moved(line), baseline: line.baseline + band.y0, words: line.words.map(moved) }));
}

/** The bands of each frame, cut from `raster` (the whole page, `scale` pixels per page unit) with the layer's words inside them. */
export function cutBands(frames: readonly PageFrame[], lines: readonly LayerLine[], raster: GrayImage, scale: number): CutFrame[] {
  return frames.map(({ rect, continuation }) => {
    const { header, columns } = columnsOf(raster, rect, raster.width);
    const bands: Pick<ScanPart, 'role' | 'rect'>[] = [
      ...(header ? [{ role: 'header' as const, rect: header }] : []),
      ...columns.map((column) => ({ role: 'column' as const, rect: column })),
    ];
    return {
      rect,
      continuation,
      bands: bands.map((band) => {
        const raw = crop(raster, band.rect);
        return { ...band, layer: layerWordsIn(lines, band.rect, scale), image: levels(raw), raw };
      }),
    };
  });
}

/** Second looks at the bands of one page, each taken of the pictures of its band. */
function bandLooks(cut: readonly CutFrame[], ocr: OcrEngine): LookAt | null {
  const pictures = new Map<Rect, BandPictures>(cut.flatMap(({ bands }) => bands.map((band): [Rect, BandPictures] => [band.rect, band])));
  return lookTaker(ocr, (part) => pictures.get(part.rect));
}

/** The statblock boxes in a page's cut frames, recognised and looked at again where their reading asks. */
export async function readFrames(page: number, cut: readonly CutFrame[], scale: number, lines: readonly LayerLine[], ocr: OcrEngine, signal: AbortSignal): Promise<ScanBox[]> {
  const frames = await Promise.all(cut.map(async ({ rect, continuation, bands }): Promise<ScannedFrame> => {
    const parts = await Promise.all(bands.map(async ({ image, raw: _raw, ...band }): Promise<ScanPart> => ({ ...band, ocr: onPage(await ocr.recognise(image), band.rect) })));
    return { page, rect, scale, parts, continuation };
  }));
  signal.throwIfAborted();
  const boxes = attachContinuations(frames);
  const lookAt = bandLooks(cut, ocr);
  if (!lookAt) return boxes;
  // the page's own words are known here, the book's not yet: a name the page spells out needs no look
  const context = pageContext(layerWordCounts(lines.map((line) => line.text)));
  const looked: ScanBox[] = [];
  for (const box of boxes) {
    looked.push(await lookAgain(box, lookAt, context));
    signal.throwIfAborted();
  }
  return looked;
}
