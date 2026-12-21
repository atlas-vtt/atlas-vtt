import { cutBands, readFrames } from './boxBands';
import { scaled } from './rects';
import { OCR_RASTER_WIDTH, type ScanSource } from './scanBook';
import type { OcrEngine, Rect, ScanBox } from './scanTypes';

/** A box narrower or lower than this, in pixels of the page's large picture, holds no band to read. */
const LEAST_SIDE = 24;

/**
 * A statblock box someone drew on a page, read as the scan reads a box it found: the page drawn at
 * the recogniser's width, the box's bands cut from it, cleaned and recognised, and the numbers its
 * reading leaves in doubt looked at again. The box is taken as drawn, so nothing is searched for and
 * no frame beside it joins it. `rect` is in page units; `null` where it holds too little to read.
 */
export async function scanBoxAt(source: ScanSource, ocr: OcrEngine, page: number, rect: Rect, signal: AbortSignal): Promise<ScanBox | null> {
  const lines = await source.layerLines(page);
  const raster = await source.renderGray(page, OCR_RASTER_WIDTH);
  signal.throwIfAborted();
  const scale = raster.width / source.pageSize(page).width;
  const drawn = scaled(rect, scale);
  const box: Rect = { x0: Math.max(0, drawn.x0), y0: Math.max(0, drawn.y0), x1: Math.min(raster.width, drawn.x1), y1: Math.min(raster.height, drawn.y1) };
  if (box.x1 - box.x0 < LEAST_SIDE || box.y1 - box.y0 < LEAST_SIDE) return null;
  const [read] = await readFrames(page, cutBands([{ rect: box, continuation: false }], lines, raster, scale), scale, lines, ocr, signal);
  return read ?? null;
}
