import type { Page, PDFPage } from 'mupdf';
import type { RawIndexLine, RawIndexPage } from '../read/headingDetect';
import { LAYER_STEXT_OPTIONS } from './mupdfLayer';

/**
 * Extracts a page's text lines with bounding boxes, font sizes, and weights for the search index.
 * Uses MuPDF's `asJSON()` so the entire structured-text walk stays inside WASM (one boundary crossing
 * per page rather than one per glyph), while using the same `LAYER_STEXT_OPTIONS` as the reader.
 */

interface MupdfJsonLine {
  readonly bbox?: { readonly x?: number; readonly y?: number; readonly w?: number; readonly h?: number };
  readonly font?: { readonly weight?: string; readonly size?: number };
  readonly text?: string;
}

interface MupdfJsonBlock {
  readonly type?: string;
  readonly lines?: readonly MupdfJsonLine[];
}

interface MupdfJsonPage {
  readonly blocks?: readonly MupdfJsonBlock[];
}

const SPACES = /\s+/g;

/** Reads one MuPDF page into compact lines for search indexing; frees the structured text before returning. */
export function readIndexPage(page: Page | PDFPage): RawIndexPage {
  const bounds = page.getBounds();
  const height = Math.max(0, (bounds[3] ?? 0) - (bounds[1] ?? 0));
  const stext = page.toStructuredText(LAYER_STEXT_OPTIONS);
  let json: string;
  try {
    json = stext.asJSON();
  } finally {
    stext.destroy();
  }
  const parsed = JSON.parse(json) as MupdfJsonPage;
  const lines: RawIndexLine[] = [];
  let blockIndex = 0;
  for (const block of parsed.blocks ?? []) {
    if (block.type !== 'text' || !block.lines) continue;
    for (const line of block.lines) {
      const text = (line.text ?? '').replace(SPACES, ' ').trim();
      if (!text) continue;
      const x = line.bbox?.x ?? 0;
      const y = line.bbox?.y ?? 0;
      const w = line.bbox?.w ?? 0;
      const h = line.bbox?.h ?? 0;
      const size = Math.round((line.font?.size ?? 0) * 10) / 10;
      lines.push({
        text,
        size,
        bold: line.font?.weight === 'bold',
        rect: [Math.round(x), Math.round(y), Math.round(x + w), Math.round(y + h)],
        block: blockIndex,
      });
    }
    blockIndex++;
  }
  return { height, lines };
}
