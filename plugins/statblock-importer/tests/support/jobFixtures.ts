import type { StatRecord } from '../../src/detect/detectTypes';
import type { PdfDocInfo } from '../../src/source/pdfTypes';

/** Hand-made parts of a book: a detected record, and a PDF as it opened. */

export const SHA = 'b'.repeat(64);

export function record(index: number, overrides: Partial<StatRecord> = {}): StatRecord {
  const name = overrides.name ?? `Creature ${index}`;
  return {
    id: `p${index}:s0`,
    key: `v1:${name.toLowerCase()}:1`,
    name,
    nameSpan: `p${index}:s0`,
    pages: [index],
    anchor: { page: index, bbox: [40, 40, 200, 56] },
    variant: 'v1',
    shape: 'block',
    nameLines: [0],
    lines: [1, 2],
    detection: { score: 1, reasons: [] },
    ...overrides,
  };
}

export function info(pages = 10): PdfDocInfo {
  return {
    sha256: SHA,
    byteLength: 1000,
    pageCount: pages,
    pages: Array.from({ length: pages }, () => ({ width: 600, height: 800, mediaBox: [0, 0, 600, 800] as const })),
    outline: [],
    encryption: null,
    mayExtract: true,
    textCoverage: { sampled: [0, 1], withText: [0, 1], kind: 'all' },
    title: null,
  };
}
