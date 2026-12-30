import type { RenderedImage } from '../../source/pdfTypes';
import type { Mask } from '../cutOut';
import type { Place } from './pointedFigure';

/** What lies under a place where the page tells: which of the figures on a clear ground, or empty paper. */

/** Parts of the picture's longer side: what lies nearer than one to another belongs together, as a blade to its hand. */
const PARTS = 96;
/** Parts a click may miss a thin limb by, and a place that asks for the nearest figure. */
const SLACK = 1;
const FAR = 40;

/** The figure at a place of a mask, with all that hangs or hovers about it; `null` where the place is beside every one. */
export function figureUnder(mask: Mask, at: Place, nearest = false): Mask | null {
  const { width, height, data } = mask;
  const part = Math.max(width, height) / PARTS;
  const [across, down] = [Math.ceil(width / part), Math.ceil(height / part)];
  const partAt = (x: number, y: number): number => Math.floor(y / part) * across + Math.floor(x / part);
  const filled = new Uint8Array(across * down);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if ((data[y * width + x] ?? 0) > 127) filled[partAt(x, y)] = 1;
  const under = partAt(Math.min(width - 1, Math.max(0, at.x)), Math.min(height - 1, Math.max(0, at.y)));
  let near: number[] = [];
  for (let reach = SLACK; near.length === 0 && reach <= (nearest ? FAR : SLACK); reach++) near = around(under, across, down, reach).filter((each) => filled[each]);
  if (near.length === 0) return null;
  const own = new Uint8Array(filled.length);
  const next = [...near];
  for (let each = next.pop(); each !== undefined; each = next.pop()) {
    if (own[each]) continue;
    own[each] = 1;
    for (const other of around(each, across, down, 1)) if (filled[other] && !own[other]) next.push(other);
  }
  const figure = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (own[partAt(x, y)]) figure[y * width + x] = data[y * width + x] ?? 0;
  return { width, height, data: figure };
}

function around(part: number, across: number, down: number, reach: number): number[] {
  const [x, y] = [part % across, Math.floor(part / across)];
  const found: number[] = [];
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    if (x + dx >= 0 && y + dy >= 0 && x + dx < across && y + dy < down) found.push((y + dy) * across + x + dx);
  }
  return found;
}

/** Levels of 255 a paper's own grain differs by from part to part. */
const GRAIN = 9;
/** Paper goes on to an edge of the picture over at least this share of it. */
const PAPER = 0.08;

/** Whether a place is empty paper: one colour that goes on far, and out of the picture. */
export function emptyAt({ width, height, rgba }: RenderedImage, at: Place): boolean {
  const part = Math.max(width, height) / PARTS;
  const [across, down] = [Math.ceil(width / part), Math.ceil(height / part)];
  /** The middle pixel of a part, and how far others in it lie from that. */
  const colour = (index: number): readonly [number, number, number, number] => {
    const [x, y] = [(index % across) * part, Math.floor(index / across) * part];
    const pixel = (dx: number, dy: number): number => (Math.min(height - 1, Math.floor(y + part * dy)) * width + Math.min(width - 1, Math.floor(x + part * dx))) * 4;
    const middle = pixel(0.5, 0.5);
    const apart = [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([dx, dy]) => pixel(dx ?? 0, dy ?? 0));
    const far = Math.max(...apart.flatMap((other) => [0, 1, 2].map((channel) => Math.abs((rgba[other + channel] ?? 0) - (rgba[middle + channel] ?? 0)))));
    return [rgba[middle] ?? 0, rgba[middle + 1] ?? 0, rgba[middle + 2] ?? 0, far];
  };
  const start = Math.min(down - 1, Math.max(0, Math.floor(at.y / part))) * across + Math.min(across - 1, Math.max(0, Math.floor(at.x / part)));
  const here = colour(start);
  if (here[3] > GRAIN) return false;
  const seen = new Uint8Array(across * down);
  const next = [start];
  let [count, out] = [0, false];
  for (let index = next.pop(); index !== undefined; index = next.pop()) {
    if (seen[index]) continue;
    seen[index] = 1;
    const there = colour(index);
    if (there[3] > GRAIN || [0, 1, 2].some((channel) => Math.abs((there[channel] ?? 0) - (here[channel] ?? 0)) > GRAIN)) continue;
    count++;
    const [x, y] = [index % across, Math.floor(index / across)];
    if (x === 0 || y === 0 || x === across - 1 || y === down - 1) out = true;
    next.push(...around(index, across, down, 1));
  }
  return out && count > across * down * PAPER;
}
