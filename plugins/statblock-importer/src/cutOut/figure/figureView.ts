import { rectArea, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Framed, Mask } from '../cutOut';
import { cellsOf } from './gridMask';
import { MASK_SIZE } from './network/hints';
import { INPUT_SIZE } from './network/imageEncoder';
import { resample, tentTable } from './resample';

/**
 * How much around the square the network sees, of the square's side. Without a margin it takes the square's edges for the
 * figure's; with more, the figure is smaller than it need be.
 */
const MARGIN = 0.25;

/** The mean and spread of each colour in the pictures the network was trained on, 0 to 255. */
const LUT_R = Float32Array.from({ length: 256 }, (_, v) => (v - 123.675) / 58.395);
const LUT_G = Float32Array.from({ length: 256 }, (_, v) => (v - 116.28) / 57.12);
const LUT_B = Float32Array.from({ length: 256 }, (_, v) => (v - 103.53) / 57.375);

/** A part of an image as the network sees it: its longer side is `INPUT_SIZE`. */
export interface FigureView {
  /** The part, in whole pixels of the image. */
  readonly area: Rect;
  /** The network's pixels to one of the image's. */
  readonly scale: number;
  /** The square framed, or the part of it that is no print (`besidePrint`), in the network's pixels, within the view. */
  readonly framed: Rect;
  /** The blocks of print, line by line, in the network's pixels. */
  readonly print: readonly (readonly Rect[])[];
  readonly width: number;
  readonly height: number;
}

type Size = { readonly width: number; readonly height: number };

export function viewAround(image: Size, framed: Framed, print: readonly (readonly Rect[])[] = []): FigureView {
  const margin = Math.max(framed[2] - framed[0], framed[3] - framed[1]) * MARGIN;
  const x0 = Math.max(0, Math.min(image.width - 1, Math.round(framed[0] - margin)));
  const y0 = Math.max(0, Math.min(image.height - 1, Math.round(framed[1] - margin)));
  return viewOf([x0, y0, Math.max(x0 + 1, Math.min(image.width, Math.round(framed[2] + margin))), Math.max(y0 + 1, Math.min(image.height, Math.round(framed[3] + margin)))], framed, print);
}

export const viewOfAll = ({ width, height }: Size, framed: Framed, print: readonly (readonly Rect[])[] = []): FigureView => viewOf([0, 0, width, height], framed, print);

function viewOf(area: Rect, framed: Framed, print: readonly (readonly Rect[])[]): FigureView {
  const [across, down] = [area[2] - area[0], area[3] - area[1]];
  const scale = INPUT_SIZE / Math.max(across, down);
  const view = { area, scale, width: Math.max(1, Math.round(across * scale)), height: Math.max(1, Math.round(down * scale)) };
  const within = (rect: Rect): Rect => [...toView(view, rect[0], rect[1]), ...toView(view, rect[2], rect[3])];
  const seen = print.map((block) => block.map(within).filter((line) => rectArea(line) > 0)).filter((block) => block.length > 0);
  return { ...view, framed: within(framed), print: seen };
}

/** A place of the image in the network's pixels, brought into the view. */
export function toView({ area, scale, width, height }: Omit<FigureView, 'framed' | 'print'>, x: number, y: number): readonly [x: number, y: number] {
  return [Math.min(width, Math.max(0, (x - area[0]) * scale)), Math.min(height, Math.max(0, (y - area[1]) * scale))];
}

/** The network's input: red, green, blue and a zero for each of `INPUT_SIZE` squared pixels; zeros where the view ends. */
export function pixelsOfView(image: RenderedImage, { area, width, height }: FigureView): Float32Array {
  const [left, top] = area;
  const [across, down] = [area[2] - left, area[3] - top];
  const hTab = tentTable(across, width);
  const vTab = tentTable(down, height);
  const rgba = image.rgba;
  const imgW = image.width;
  // Fuse colour normalisation into the horizontal tent pass and write the vertical pass straight into the padded RGBA output.
  const narrowed = new Float32Array(width * down * 3);
  for (let y = 0; y < down; y++) {
    const srcRow = (top + y) * imgW + left;
    const dstRow = y * width * 3;
    for (let x = 0; x < width; x++) {
      const f = hTab.first[x]!;
      const off = hTab.offset[x]!;
      const n = hTab.count[x]!;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let i = 0; i < n; i++) {
        const p = (srcRow + f + i) * 4;
        const share = hTab.shares[off + i]!;
        sr = Math.fround(sr + LUT_R[rgba[p]!]! * share);
        sg = Math.fround(sg + LUT_G[rgba[p + 1]!]! * share);
        sb = Math.fround(sb + LUT_B[rgba[p + 2]!]! * share);
      }
      const to = dstRow + x * 3;
      narrowed[to] = sr;
      narrowed[to + 1] = sg;
      narrowed[to + 2] = sb;
    }
  }
  const pixels = new Float32Array(INPUT_SIZE * INPUT_SIZE * 4);
  const row3 = width * 3;
  for (let y = 0; y < height; y++) {
    const f = vTab.first[y]!;
    const off = vTab.offset[y]!;
    const n = vTab.count[y]!;
    const dstRow = y * INPUT_SIZE * 4;
    for (let i = 0; i < n; i++) {
      const srcRow = (f + i) * row3;
      const share = vTab.shares[off + i]!;
      for (let x = 0, s = srcRow, d = dstRow; x < width; x++, s += 3, d += 4) {
        pixels[d] = pixels[d]! + narrowed[s]! * share;
        pixels[d + 1] = pixels[d + 1]! + narrowed[s + 1]! * share;
        pixels[d + 2] = pixels[d + 2]! + narrowed[s + 2]! * share;
      }
    }
  }
  return pixels;
}

const share = (logit: number): number => 255 / (1 + Math.exp(-logit));

/** The network's mask as a mask of the image: 0 outside the view. */
export function maskOfLogits(image: Size, view: FigureView, logits: Float32Array): Mask {
  const { across, down } = cellsOf(view);
  const seen = new Float32Array(across * down);
  for (let y = 0; y < down; y++) seen.set(logits.subarray(y * MASK_SIZE, y * MASK_SIZE + across), y * across);
  const [left, top, right, bottom] = view.area;
  const { width, height, numbers } = resample({ width: across, height: down, numbers: seen }, 1, right - left, bottom - top);
  const data = new Uint8Array(image.width * image.height);
  for (let y = 0; y < height; y++) {
    const srcRow = y * width;
    const dstRow = (top + y) * image.width + left;
    for (let x = 0; x < width; x++) data[dstRow + x] = Math.round(share(numbers[srcRow + x]!));
  }
  return { width: image.width, height: image.height, data };
}

/** Outside the view there is no figure. */
const NONE = -8;

/** A mask of the image as the network's: what `maskOfLogits` makes a mask of. */
export function logitsOfMask(view: FigureView, mask: Mask): Float32Array {
  const [left, top, right, bottom] = view.area;
  const [width, height] = [right - left, bottom - top];
  const cut = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const srcRow = (top + y) * mask.width + left;
    const dstRow = y * width;
    for (let x = 0; x < width; x++) cut[dstRow + x] = mask.data[srcRow + x]!;
  }
  const { across, down } = cellsOf(view);
  const cells = resample({ width, height, numbers: cut }, 1, across, down).numbers;
  const logits = new Float32Array(MASK_SIZE * MASK_SIZE).fill(NONE);
  for (let y = 0; y < down; y++) {
    const srcRow = y * across;
    const dstRow = y * MASK_SIZE;
    for (let x = 0; x < across; x++) {
      const part = Math.min(254.9, Math.max(0.1, cells[srcRow + x]!)) / 255;
      logits[dstRow + x] = Math.log(part / (1 - part));
    }
  }
  return logits;
}
