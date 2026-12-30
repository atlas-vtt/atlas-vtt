import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import type { Framed, Mask } from '../cutOut';
import { MASK_SIZE } from './network/hints';
import { INPUT_SIZE } from './network/imageEncoder';
import { resample } from './resample';

/**
 * What the network sees: the part framed and a quarter of its size on every side, as far as the image goes. Without that
 * margin it takes the frame's edges for the figure's; with more, the figure is smaller than it need be.
 */
const MARGIN = 0.25;

/** The mean and spread of each colour in the pictures the network was trained on, 0 to 255. */
const MEAN = [123.675, 116.28, 103.53] as const;
const SPREAD = [58.395, 57.12, 57.375] as const;

export interface FigureView {
  /** The network's input: red, green, blue and a zero for each of `INPUT_SIZE` squared pixels; zeros where the view ends. */
  readonly pixels: Float32Array;
  /** The part framed, in the network's pixels, within the view. */
  readonly framed: Rect;
  /** The view's size in the network's pixels: its longer side is `INPUT_SIZE`. */
  readonly width: number;
  readonly height: number;
  /** From the image's pixels to the network's. */
  toView(x: number, y: number): readonly [x: number, y: number];
  /** The logits of a mask of the network's as a mask of the image: 0 outside the view. */
  toMask(logits: Float32Array): Mask;
}

export function viewFigure(image: RenderedImage, framed: Framed): FigureView {
  const margin = Math.max(framed[2] - framed[0], framed[3] - framed[1]) * MARGIN;
  const left = Math.max(0, Math.min(image.width - 1, Math.round(framed[0] - margin)));
  const top = Math.max(0, Math.min(image.height - 1, Math.round(framed[1] - margin)));
  const cutWidth = Math.max(1, Math.min(image.width, Math.round(framed[2] + margin)) - left);
  const cutHeight = Math.max(1, Math.min(image.height, Math.round(framed[3] + margin)) - top);
  const scale = INPUT_SIZE / Math.max(cutWidth, cutHeight);
  const width = Math.max(1, Math.round(cutWidth * scale));
  const height = Math.max(1, Math.round(cutHeight * scale));

  const cut = new Float32Array(cutWidth * cutHeight * 3);
  for (let y = 0; y < cutHeight; y++) for (let x = 0; x < cutWidth; x++) for (let channel = 0; channel < 3; channel++) {
    const value = image.rgba[((top + y) * image.width + left + x) * 4 + channel] ?? 0;
    cut[(y * cutWidth + x) * 3 + channel] = (value - (MEAN[channel] ?? 0)) / (SPREAD[channel] ?? 1);
  }
  const { numbers } = resample({ width: cutWidth, height: cutHeight, numbers: cut }, 3, width, height);
  const pixels = new Float32Array(INPUT_SIZE * INPUT_SIZE * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let channel = 0; channel < 3; channel++) {
    pixels[(y * INPUT_SIZE + x) * 4 + channel] = numbers[(y * width + x) * 3 + channel] ?? 0;
  }

  const toView = (x: number, y: number): readonly [number, number] => [
    Math.min(width, Math.max(0, (x - left) * scale)),
    Math.min(height, Math.max(0, (y - top) * scale)),
  ];
  const [x0, y0] = toView(framed[0], framed[1]);
  const [x1, y1] = toView(framed[2], framed[3]);
  return {
    pixels, framed: [x0, y0, x1, y1], width, height, toView,
    toMask(logits): Mask {
      const across = Math.max(1, Math.round((width * MASK_SIZE) / INPUT_SIZE));
      const down = Math.max(1, Math.round((height * MASK_SIZE) / INPUT_SIZE));
      const seen = new Float32Array(across * down);
      for (let y = 0; y < down; y++) seen.set(logits.subarray(y * MASK_SIZE, y * MASK_SIZE + across), y * across);
      const full = resample({ width: across, height: down, numbers: seen }, 1, cutWidth, cutHeight).numbers;
      const data = new Uint8Array(image.width * image.height);
      for (let y = 0; y < cutHeight; y++) for (let x = 0; x < cutWidth; x++) {
        data[(top + y) * image.width + left + x] = Math.round(255 / (1 + Math.exp(-(full[y * cutWidth + x] ?? 0))));
      }
      return { width: image.width, height: image.height, data };
    },
  };
}
