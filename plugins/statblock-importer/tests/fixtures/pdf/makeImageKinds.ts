import {
  clip, closePath, concatTransformationMatrix, drawObject, endPath, fill, lineTo, moveTo, PDFDocument, PDFHexString, popGraphicsState,
  pushGraphicsState, rectangle, setFillingRgbColor, type PDFName, type PDFPage, type PDFRef,
} from 'pdf-lib';
import type { Mupdf } from '../../../src/source/mupdfLoader';

/**
 * A page holding one picture of every kind a book may store art as, each over a coloured panel so
 * transparency shows: 8-bit RGB with a soft mask (as stored, at half its resolution, inverted by a
 * decode array, premultiplied with a matte), gray, bilevel, CMYK, indexed, 16-bit, JPEG (RGB and
 * CMYK), an explicit stencil mask, a colour-key mask, a stencil painted with the fill colour,
 * placements flipped, quarter-turned, turned by 20° and bleeding off the page, and one clipped to
 * a curve. The pictures are asymmetric (a gradient, a disc in the left third, a bar along the top),
 * so a stride, a flip or a squeeze shows. JPEGs are encoded with MuPDF; JPEG 2000 has no encoder
 * here (the corpus run checks real ones).
 */

export const KIND_WIDTH = 90;
export const KIND_HEIGHT = 60;
const PAGE: readonly [number, number] = [420, 640];

export interface ImageKind {
  readonly name: string;
  /** Adds the image object and draws it at the placement. */
  readonly draw: (doc: PDFDocument, page: PDFPage, at: readonly [number, number, number, number, number, number]) => void;
}

/** Colour (0–255) of the picture at a pixel. */
function colour(x: number, y: number): [number, number, number] {
  return [Math.round((x * 255) / (KIND_WIDTH - 1)), Math.round((y * 255) / (KIND_HEIGHT - 1)), (x + 2 * y) % 64 < 32 ? 220 : 40];
}

/** Opacity (0–255) of the picture at a pixel: a soft disc in the left third and a bar along the top. */
function opacity(x: number, y: number, width = KIND_WIDTH, height = KIND_HEIGHT): number {
  const fx = x / width;
  const fy = y / height;
  if (fy < 0.12) return 255;
  const distance = Math.hypot(fx - 0.3, (fy - 0.55) * (height / width)) / 0.22;
  return Math.round(255 * Math.max(0, Math.min(1, (1 - distance) * 4)));
}

function samples(components: number, bits: 8 | 16, value: (x: number, y: number) => readonly number[], width = KIND_WIDTH, height = KIND_HEIGHT): Uint8Array {
  const bytes = new Uint8Array(width * height * components * (bits / 8));
  let at = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (const component of value(x, y)) {
        if (bits === 16) {
          const wide = Math.min(65535, component * 257 + ((x * 7 + y) % 200));
          bytes[at++] = wide >> 8;
          bytes[at++] = wide & 0xff;
        } else bytes[at++] = component;
      }
    }
  }
  return bytes;
}

function toCmyk([r, g, b]: readonly number[]): number[] {
  const c = 255 - (r ?? 0);
  const m = 255 - (g ?? 0);
  const yellow = 255 - (b ?? 0);
  const k = Math.min(c, m, yellow);
  return [c - k, m - k, yellow - k, k];
}

function image(doc: PDFDocument, bytes: Uint8Array, dict: Record<string, unknown>, width = KIND_WIDTH, height = KIND_HEIGHT): PDFRef {
  return doc.context.register(doc.context.flateStream(bytes, { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ...dict }));
}

function softMask(doc: PDFDocument, extra: Record<string, unknown> = {}, scale = 1, invert = false): PDFRef {
  const width = Math.round(KIND_WIDTH * scale);
  const height = Math.round(KIND_HEIGHT * scale);
  const alpha = samples(1, 8, (x, y) => [invert ? 255 - opacity(x, y, width, height) : opacity(x, y, width, height)], width, height);
  return image(doc, alpha, { ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...extra }, width, height);
}

function placed(page: PDFPage, name: PDFName, at: readonly number[], before: () => void = () => {}): void {
  const [a, b, c, d, e, f] = at as [number, number, number, number, number, number];
  page.pushOperators(pushGraphicsState());
  before();
  page.pushOperators(concatTransformationMatrix(a, b, c, d, e, f), drawObject(name), popGraphicsState());
}

function xobject(page: PDFPage, ref: PDFRef): PDFName {
  return page.node.newXObject('Im', ref);
}

const rgb = (x: number, y: number): readonly number[] => colour(x, y);

function kinds(mupdf: Mupdf): ImageKind[] {
  const simple = (name: string, make: (doc: PDFDocument) => PDFRef, before?: (page: PDFPage) => void): ImageKind => ({
    name, draw: (doc, page, at) => placed(page, xobject(page, make(doc)), at, before ? () => before(page) : undefined),
  });
  const jpeg = (cmyk: boolean): Uint8Array => {
    const pixmap = new mupdf.Pixmap(cmyk ? mupdf.ColorSpace.DeviceCMYK : mupdf.ColorSpace.DeviceRGB, [0, 0, KIND_WIDTH, KIND_HEIGHT], false);
    try {
      const pixels = pixmap.getPixels();
      const stride = pixmap.getStride();
      const n = cmyk ? 4 : 3;
      for (let y = 0; y < KIND_HEIGHT; y++) {
        for (let x = 0; x < KIND_WIDTH; x++) (cmyk ? toCmyk(colour(x, y)) : colour(x, y)).forEach((value, at) => { pixels[y * stride + x * n + at] = value; });
      }
      return pixmap.asJPEG(92, false).slice();
    } finally {
      pixmap.destroy();
    }
  };
  return [
    simple('rgb + soft mask', (doc) => image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: softMask(doc) })),
    simple('soft mask at half resolution', (doc) => image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: softMask(doc, {}, 0.5) })),
    simple('soft mask with decode [1 0]', (doc) => image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: softMask(doc, { Decode: [1, 0] }, 1, true) })),
    simple('soft mask with matte', (doc) => image(doc, samples(3, 8, (x, y) => colour(x, y).map((value) => Math.round((value * opacity(x, y)) / 255))), {
      ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: softMask(doc, { Matte: [0, 0, 0] }),
    })),
    simple('gray', (doc) => image(doc, samples(1, 8, (x, y) => [colour(x, y)[0]]), { ColorSpace: 'DeviceGray', BitsPerComponent: 8 })),
    simple('bilevel', (doc) => {
      const bytes = new Uint8Array(Math.ceil(KIND_WIDTH / 8) * KIND_HEIGHT);
      for (let y = 0; y < KIND_HEIGHT; y++) for (let x = 0; x < KIND_WIDTH; x++) if (opacity(x, y) > 128 !== x > 70) bytes[y * Math.ceil(KIND_WIDTH / 8) + (x >> 3)]! |= 0x80 >> (x & 7);
      return image(doc, bytes, { ColorSpace: 'DeviceGray', BitsPerComponent: 1 });
    }),
    simple('cmyk + soft mask', (doc) => image(doc, samples(4, 8, (x, y) => toCmyk(colour(x, y))), { ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, SMask: softMask(doc) })),
    simple('indexed, 4 bits', (doc) => {
      const palette = Array.from({ length: 16 }, (_, at) => [at * 17, 255 - at * 17, (at * 53) % 256]);
      const bytes = new Uint8Array(Math.ceil(KIND_WIDTH / 2) * KIND_HEIGHT);
      for (let y = 0; y < KIND_HEIGHT; y++) for (let x = 0; x < KIND_WIDTH; x++) bytes[y * Math.ceil(KIND_WIDTH / 2) + (x >> 1)]! |= (Math.floor((x * 16) / KIND_WIDTH) ^ (y >> 4)) << (x & 1 ? 0 : 4);
      const lookup = PDFHexString.of(palette.flat().map((value) => value.toString(16).padStart(2, '0')).join(''));
      return image(doc, bytes, { ColorSpace: ['Indexed', 'DeviceRGB', 15, lookup], BitsPerComponent: 4, SMask: softMask(doc) });
    }),
    simple('16-bit rgb + 16-bit soft mask', (doc) => image(doc, samples(3, 16, rgb), {
      ColorSpace: 'DeviceRGB', BitsPerComponent: 16, SMask: image(doc, samples(1, 16, (x, y) => [opacity(x, y)]), { ColorSpace: 'DeviceGray', BitsPerComponent: 16 }),
    })),
    simple('jpeg rgb + soft mask', (doc) => doc.context.register(doc.context.stream(jpeg(false), {
      Type: 'XObject', Subtype: 'Image', Width: KIND_WIDTH, Height: KIND_HEIGHT, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', SMask: softMask(doc),
    }))),
    simple('jpeg cmyk', (doc) => doc.context.register(doc.context.stream(jpeg(true), {
      Type: 'XObject', Subtype: 'Image', Width: KIND_WIDTH, Height: KIND_HEIGHT, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'DCTDecode',
    }))),
    simple('explicit stencil mask', (doc) => {
      const row = Math.ceil(KIND_WIDTH / 8);
      const bits = new Uint8Array(row * KIND_HEIGHT);
      // A set bit masks the pixel out (Decode [0 1]).
      for (let y = 0; y < KIND_HEIGHT; y++) for (let x = 0; x < KIND_WIDTH; x++) if (opacity(x, y) < 128) bits[y * row + (x >> 3)]! |= 0x80 >> (x & 7);
      const mask = image(doc, bits, { ImageMask: true, BitsPerComponent: 1 });
      return image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Mask: mask });
    }),
    simple('colour-key mask', (doc) => image(doc, samples(3, 8, (x, y) => (opacity(x, y) < 128 ? [0, 255, 0] : colour(x, y).map((value) => Math.min(value, 200)))), {
      ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Mask: [0, 10, 245, 255, 0, 10],
    })),
    simple('stencil in the fill colour', (doc) => {
      const row = Math.ceil(KIND_WIDTH / 8);
      const bits = new Uint8Array(row * KIND_HEIGHT);
      for (let y = 0; y < KIND_HEIGHT; y++) for (let x = 0; x < KIND_WIDTH; x++) if (opacity(x, y) < 128) bits[y * row + (x >> 3)]! |= 0x80 >> (x & 7);
      return image(doc, bits, { ImageMask: true, BitsPerComponent: 1 });
    }, (page) => page.pushOperators(setFillingRgbColor(0.85, 0.2, 0.1))),
    {
      name: 'clipped to a curve',
      draw: (doc, page, at) => {
        const [, , , , x, y] = at;
        const name = xobject(page, image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8 }));
        placed(page, name, at, () => page.pushOperators(moveTo(x, y), lineTo(x + 90, y + 8), lineTo(x + 50, y + 60), lineTo(x + 4, y + 42), closePath(), clip(), endPath()));
      },
    },
  ];
}

/** Where each kind is placed: a grid of cells, some flipped, turned or off the page. */
function placements(count: number): [number, number, number, number, number, number][] {
  return Array.from({ length: count }, (_, at) => {
    const x = 12 + (at % 4) * 102;
    const y = PAGE[1] - 90 - Math.floor(at / 4) * 120;
    return [KIND_WIDTH, 0, 0, KIND_HEIGHT, x, y];
  });
}

export interface ImageKindsBook {
  readonly bytes: Uint8Array;
  /** Kind names in drawing order, then the placement variants. */
  readonly names: readonly string[];
}

export async function makeImageKinds(mupdf: Mupdf): Promise<ImageKindsBook> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([...PAGE]);
  page.pushOperators(setFillingRgbColor(0.2, 0.45, 0.5), rectangle(0, 0, PAGE[0], PAGE[1]), fill());
  const list = kinds(mupdf);
  const cells = placements(list.length + 4);
  const names: string[] = [];
  list.forEach((kind, at) => {
    kind.draw(doc, page, cells[at]!);
    names.push(kind.name);
  });
  // The same picture (RGB with a soft mask) placed flipped, quarter-turned, turned by 20° and bleeding off the page.
  const variant = (name: string, at: [number, number, number, number, number, number]): void => {
    const ref = image(doc, samples(3, 8, rgb), { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: softMask(doc) });
    placed(page, xobject(page, ref), at);
    names.push(name);
  };
  const [fx, fy] = cells[list.length]!.slice(4) as [number, number];
  variant('flipped', [-KIND_WIDTH, 0, 0, KIND_HEIGHT, fx + KIND_WIDTH, fy]);
  const [qx, qy] = cells[list.length + 2]!.slice(4) as [number, number];
  variant('quarter-turned', [0, KIND_WIDTH, -KIND_HEIGHT, 0, qx + KIND_HEIGHT, qy]);
  const [tx, ty] = cells[list.length + 3]!.slice(4) as [number, number];
  const turn = (20 * Math.PI) / 180;
  variant('turned by 20°', [KIND_WIDTH * Math.cos(turn), KIND_WIDTH * Math.sin(turn), -KIND_HEIGHT * Math.sin(turn), KIND_HEIGHT * Math.cos(turn), tx + 20, ty - 5]);
  const [, by] = cells[list.length + 1]!.slice(4) as [number, number];
  variant('bleeding off the page', [KIND_WIDTH, 0, 0, KIND_HEIGHT, -30, by]);
  return { bytes: await doc.save({ useObjectStreams: false }), names };
}
