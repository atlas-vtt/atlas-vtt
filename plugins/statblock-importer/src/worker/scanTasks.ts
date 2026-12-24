import type { GrayImage, LayerLine } from '../scan/scanTypes';
import type { PdfSource } from '../source/PdfSource';

/**
 * What the reading of a scanned book asks of the worker: a page's text layer, hidden text included,
 * and the whole page as luminance for the recogniser. The raster leaves the worker by transfer.
 */
export class ScanTasks {
  constructor(private readonly source: () => PdfSource) {}

  layer(page: number): LayerLine[] {
    return this.source().layerLines(page);
  }

  gray(page: number, width: number): GrayImage {
    return this.source().renderPageGray(page, width);
  }
}
