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

/** Levels of 255 by which a paper's parts differ from one to the next, and all in all: stains, shading, a printed pattern. */
const NEXT = 7;
const ALL = 42;
/** Levels by which the pixels of one part of a paper differ: its grain, and the ghosts print leaves in a scan. */
const GRAIN = 34;
/** Paper goes on to an edge of the picture over at least this share of it. */
const PAPER = 0.05;
/** Darker than this, by its mean colour, no paper is: a silhouette runs into the night behind it, and is one of a creature. */
const LIGHT = 100;
/** Pixels looked at along each side of a part. */
const SAMPLES = 4;

type Colour = readonly [number, number, number];

/** Whether a place is empty paper: a ground of one kind that goes on far, and out of the picture. */
export function emptyAt({ width, height, rgba }: RenderedImage, at: Place): boolean {
  const part = Math.max(width, height) / PARTS;
  const [across, down] = [Math.ceil(width / part), Math.ceil(height / part)];
  const known = new Map<number, Colour | null>();
  /** The mean colour of a part; `null` where something is drawn in it. */
  const ground = (index: number): Colour | null => {
    const before = known.get(index);
    if (before !== undefined) return before;
    const [least, most, sum] = [[255, 255, 255], [0, 0, 0], [0, 0, 0]];
    for (let dy = 0; dy < SAMPLES; dy++) for (let dx = 0; dx < SAMPLES; dx++) {
      const x = Math.min(width - 1, Math.floor(((index % across) + (dx + 0.5) / SAMPLES) * part));
      const y = Math.min(height - 1, Math.floor((Math.floor(index / across) + (dy + 0.5) / SAMPLES) * part));
      for (let channel = 0; channel < 3; channel++) {
        const value = rgba[(y * width + x) * 4 + channel] ?? 0;
        least[channel] = Math.min(least[channel] ?? 0, value);
        most[channel] = Math.max(most[channel] ?? 0, value);
        sum[channel] = (sum[channel] ?? 0) + value / SAMPLES ** 2;
      }
    }
    const even = [0, 1, 2].every((channel) => (most[channel] ?? 0) - (least[channel] ?? 0) <= GRAIN);
    const colour: Colour | null = even ? [sum[0] ?? 0, sum[1] ?? 0, sum[2] ?? 0] : null;
    known.set(index, colour);
    return colour;
  };
  const start = Math.min(down - 1, Math.max(0, Math.floor(at.y / part))) * across + Math.min(across - 1, Math.max(0, Math.floor(at.x / part)));
  const here = ground(start);
  if (!here || (here[0] + here[1] + here[2]) / 3 < LIGHT) return false;
  const seen = new Uint8Array(across * down);
  seen[start] = 1;
  const next = [start];
  let [count, out] = [0, false];
  for (let index = next.pop(); index !== undefined; index = next.pop()) {
    const colour = ground(index) ?? here;
    count++;
    const [x, y] = [index % across, Math.floor(index / across)];
    if (x === 0 || y === 0 || x === across - 1 || y === down - 1) out = true;
    for (const other of around(index, across, down, 1)) {
      const there = seen[other] ? null : ground(other);
      if (!there || farApart(colour, there) > NEXT || farApart(here, there) > ALL) continue;
      seen[other] = 1;
      next.push(other);
    }
  }
  return out && count > across * down * PAPER;
}

const farApart = (a: Colour, b: Colour): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
