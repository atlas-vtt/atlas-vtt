import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { outside } from './outside';
import type { PageDrawing } from './pageDrawing';

type Colour = readonly [number, number, number];

function distance(rgba: Uint8ClampedArray, at: number, paper: Colour): number {
  return Math.max(Math.abs(rgba[at]! - paper[0]), Math.abs(rgba[at + 1]! - paper[1]), Math.abs(rgba[at + 2]! - paper[2]));
}

function border({ width, rgba }: RenderedImage, box: Rect): { paper: Colour; noise: number } | null {
  const samples: number[] = [];
  const bins = new Uint32Array(4096);
  let mode = 0;
  const sample = (x: number, y: number): void => {
    const at = 4 * (y * width + x);
    const key = ((rgba[at]! >> 4) << 8) | ((rgba[at + 1]! >> 4) << 4) | (rgba[at + 2]! >> 4);
    if (++bins[key]! > bins[mode]!) mode = key;
    samples.push(at);
  };
  for (let x = box[0] + 1; x < box[2] - 1; x++) {
    sample(x, box[1] + 1);
    sample(x, box[3] - 2);
  }
  for (let y = box[1] + 1; y < box[3] - 1; y++) {
    sample(box[0] + 1, y);
    sample(box[2] - 2, y);
  }
  const centre: Colour = [(mode >> 8) * 16 + 8, ((mode >> 4) & 15) * 16 + 8, (mode & 15) * 16 + 8];
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (const at of samples) {
    if (distance(rgba, at, centre) > 15) continue;
    r += rgba[at]!;
    g += rgba[at + 1]!;
    b += rgba[at + 2]!;
    count++;
  }
  if (count < samples.length / 2) return null;
  const paper: Colour = [r / count, g / count, b / count];
  let deviation = 0;
  for (const at of samples) {
    const d = distance(rgba, at, paper);
    if (d <= 15) deviation += d;
  }
  return { paper, noise: Math.max(4, Math.min(16, 3 * deviation / count)) };
}

export function ground(bare: RenderedImage, sample: RenderedImage, box: Rect, placed: boolean): PageDrawing {
  const { width, height } = bare;
  const data = new Uint8Array(width * height);
  const known = { width, height, data };
  const w = rectWidth(box);
  const h = rectHeight(box);
  const edge = w >= 6 && h >= 6 ? border(sample, box) : null;
  const painted = (): PageDrawing => {
    for (let y = box[1]; y < box[3]; y++) data.fill(128, y * width + box[0], y * width + box[2]);
    return { source: 'painted', bare, art: null, known };
  };
  if (!edge) return painted();

  const ink = new Uint8Array(w * h);
  const contrast = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const offset = (y + box[1]) * width + box[0];
    for (let x = 0; x < w; x++) {
      const d = distance(sample.rgba, 4 * (offset + x), edge.paper);
      contrast[y * w + x] = d;
      if (d > edge.noise) ink[y * w + x] = 1;
      data[offset + x] = 128;
    }
  }
  // Connectivity matters more than colour. A beard and the paper can have identical RGB.
  const open = outside(ink, w, h, 0);
  let cleared = 0;
  for (let y = 0; y < h; y++) {
    const offset = (y + box[1]) * width + box[0];
    for (let x = 0; x < w; x++) if (open[y * w + x]) {
      data[offset + x] = 0;
      cleared++;
    }
  }
  // A thin frame around a painting is not a sample of the ground behind the subject.
  if (cleared < w * h * 0.08) return painted();
  if (placed) {
    // At a painted contour even a strong colour can contain paper. Only a dark solid stroke
    // or a patch well inside the pigment can anchor the foreground.
    for (let y = 0; y < h; y++) {
      const row = (y + box[1]) * width + box[0];
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (!data[i]) continue;
        const at = y * w + x;
        const d = contrast[at]!;
        if (d === 255 || (d > 100 && surrounded(contrast, at, x, y, w, h))) data[i] = 255;
      }
    }
  }
  return { source: 'ground', bare, art: null, known };
}

function surrounded(contrast: Uint8Array, i: number, x: number, y: number, w: number, h: number): boolean {
  if (x < 3 || y < 3 || x + 3 >= w || y + 3 >= h) return false;
  for (let step = 1; step <= 3; step++) {
    const min = Math.min(contrast[i - step]!, contrast[i + step]!, contrast[i - step * w]!, contrast[i + step * w]!);
    if (min < 40 || min < contrast[i]! - 50) return false;
  }
  return true;
}
