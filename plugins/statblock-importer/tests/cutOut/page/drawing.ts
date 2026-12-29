import { PDFDocument, type PDFPage } from 'pdf-lib';
import type { Rect } from '../../../src/geometry/rect';
import { pageArt } from '../../../src/cutOut/page/pageArt';
import type { PageArt } from '../../../src/cutOut/cutOut';
import { loadMupdf } from '../../../src/source/mupdfLoader';
import type { RenderedImage } from '../../../src/source/pdfTypes';

type Colour = readonly [number, number, number];
type Pixel = readonly [number, number, number, number];
export const sheet: Rect = [0, 0, 200, 200];
export const frame: Rect = [40, 40, 160, 160];

export function content(page: PDFPage, operators: string): void {
  const context = page.doc.context;
  page.node.addContentStream(context.register(context.stream(operators)));
}

export function paint(page: PDFPage, box: Rect, pixel: (x: number, y: number) => Pixel, matte?: Colour): void {
  const context = page.doc.context;
  const width = box[2] - box[0];
  const height = box[3] - box[1];
  const colours = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const [r, g, b, a] = pixel(x, y);
      colours.set([r, g, b], 3 * i);
      alpha[i] = a;
    }
  }
  const image = { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, BitsPerComponent: 8 };
  const mask = alpha.every((a) => a === 255) ? undefined : context.register(context.stream(alpha, {
    ...image, ColorSpace: 'DeviceGray', ...(matte ? { Matte: [...matte] } : {}),
  }));
  const ref = context.register(context.stream(colours, { ...image, ColorSpace: 'DeviceRGB', SMask: mask }));
  const name = page.node.newXObject('Drawing', ref);
  content(page, `q ${width} 0 0 ${height} ${box[0]} ${200 - box[3]} cm ${name} Do Q\n`);
}

export async function cut(draw: (page: PDFPage) => void, framed: Rect = frame, area: Rect = sheet): Promise<PageArt> {
  const { mupdf } = await loadMupdf();
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([200, 200]);
  draw(page);
  const doc = mupdf.Document.openDocument(await pdf.save(), 'application/pdf');
  try {
    const opened = doc.loadPage(0);
    try {
      return pageArt(mupdf, opened, area, framed, 1);
    } finally {
      opened.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export function at(image: RenderedImage | null, x: number, y: number): number[] {
  if (!image) throw new Error('Expected an isolated picture');
  const i = (y * image.width + x) * 4;
  return Array.from(image.rgba.subarray(i, i + 4));
}
