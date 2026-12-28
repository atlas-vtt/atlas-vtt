import { distanceFrom, labOfBytes } from './oklab';

/**
 * Cuts art printed on plain paper (a JPEG of a creature on a white page) out
 * of its paper, so a token's backdrop shows around it. Deterministic: the
 * paper is what lies along the art's border, and only paper reached from the
 * border goes, so a light area the art encloses (an eye, a moon behind ink)
 * stays. Pure: it works on RGBA bytes, in a worker and in tests alike.
 */

/** Alpha below which a pixel counts as transparent. */
const OPAQUE_ALPHA = 250;
/** Art with more than this share of transparent pixels brings its own cut-out. */
const OWN_ALPHA_SHARE = 0.02;
/** The border band read for the paper: this share of the shorter side, at least a pixel. */
const BORDER_BAND = 0.01;
/** OKLab distance from the paper within which a pixel is paper; JPEG noise on a white page stays near 0.02. */
const KEY_TOLERANCE = 0.05;
/** Lightness (OKLab L) from which a border counts as paper. */
const LIGHT_PAPER = 0.8;
/** Share of a light border that must be paper: the art may run off the border elsewhere. */
const LIGHT_BORDER_SHARE = 0.75;
/** A darker border counts only when nearly all of it lies within half the tolerance: a painting's edge does not. */
const UNIFORM_BORDER_SHARE = 0.98;
/** An edge pixel's own colour is trusted for its coverage only when its neighbourhood holds a colour this far from the paper (sRGB, 0–1). */
const SEPARABLE = 0.15;
/** Paper beside the art that differs from the paper by more than JPEG noise is part of the art's anti-aliased edge. */
const PAPER_NOISE = 0.02;
/** Distances are kept as bytes: this many steps per OKLab unit, which spans black to white. */
const STEPS = 255;

const BACKGROUND = 1;
const EDGE = 2;

const rgbNumber = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/** Whether the art has transparency of its own, so it needs no keying. */
export function hasOwnAlpha(rgba: Uint8ClampedArray): boolean {
  let transparent = 0;
  for (let index = 3; index < rgba.length; index += 4) if ((rgba[index] ?? 0) < OPAQUE_ALPHA) transparent++;
  return transparent > OWN_ALPHA_SHARE * (rgba.length / 4);
}

function borderIndices(width: number, height: number): number[] {
  const band = Math.max(1, Math.round(Math.min(width, height) * BORDER_BAND));
  const indices: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < band || y < band || x >= width - band || y >= height - band) indices.push(y * width + x);
    }
  }
  return indices;
}

function median(histogram: Uint32Array, count: number): number {
  let seen = 0;
  for (let value = 0; value < 256; value++) {
    seen += histogram[value] ?? 0;
    if (seen * 2 >= count) return value;
  }
  return 255;
}

/**
 * The paper colour (0xRRGGBB) of art whose border is plain paper: a light
 * colour along most of the border, or any colour along nearly all of it. Null
 * where the border is not uniform, as along a painting's edge.
 */
export function borderPaper(rgba: Uint8ClampedArray, width: number, height: number): number | null {
  const border = borderIndices(width, height);
  if (border.length === 0) return null;
  const histograms = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (const index of border) {
    for (let channel = 0; channel < 3; channel++) {
      const histogram = histograms[channel]!;
      const value = rgba[index * 4 + channel] ?? 0;
      histogram[value] = (histogram[value] ?? 0) + 1;
    }
  }
  const [r, g, b] = histograms.map((histogram) => median(histogram, border.length)) as [number, number, number];
  const paper = labOfBytes(r, g, b);
  const light = paper[0] >= LIGHT_PAPER;
  const tolerance = light ? KEY_TOLERANCE : KEY_TOLERANCE / 2;
  const distance = distanceFrom(paper);
  let near = 0;
  for (const index of border) {
    if (distance(rgba[index * 4] ?? 0, rgba[index * 4 + 1] ?? 0, rgba[index * 4 + 2] ?? 0) <= tolerance) near++;
  }
  return near / border.length >= (light ? LIGHT_BORDER_SHARE : UNIFORM_BORDER_SHARE) ? rgbNumber(r, g, b) : null;
}

/** Each pixel's distance from `paper` in byte steps. */
function distances(rgba: Uint8ClampedArray, paper: number): Uint8Array {
  const distance = distanceFrom(labOfBytes((paper >> 16) & 255, (paper >> 8) & 255, paper & 255));
  const steps = new Uint8Array(rgba.length / 4);
  for (let index = 0; index < steps.length; index++) {
    steps[index] = Math.min(255, Math.round(distance(rgba[index * 4] ?? 0, rgba[index * 4 + 1] ?? 0, rgba[index * 4 + 2] ?? 0) * STEPS));
  }
  return steps;
}

/** Paper reached from the border through paper (4-connected, so a diagonal gap in an ink line holds). */
function floodPaper(steps: Uint8Array, width: number, height: number): Uint8Array {
  const tolerance = Math.round(KEY_TOLERANCE * STEPS);
  const state = new Uint8Array(steps.length);
  const queue = new Int32Array(steps.length);
  let tail = 0;
  const reach = (index: number): void => {
    if (state[index] === 0 && (steps[index] ?? 255) <= tolerance) {
      state[index] = BACKGROUND;
      queue[tail++] = index;
    }
  };
  for (const index of borderIndices(width, height)) reach(index);
  for (let head = 0; head < tail; head++) {
    const index = queue[head] ?? 0;
    const x = index % width;
    if (x > 0) reach(index - 1);
    if (x < width - 1) reach(index + 1);
    if (index >= width) reach(index - width);
    if (index + width < steps.length) reach(index + width);
  }
  return state;
}

function forNeighbours(index: number, width: number, height: number, radius: number, visit: (neighbour: number) => void): void {
  const x = index % width;
  const y = (index - x) / width;
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      if ((dx !== 0 || dy !== 0) && nx >= 0 && nx < width) visit(ny * width + nx);
    }
  }
}

/**
 * The art's edge along the paper: paper pixels beside the art that differ
 * from the paper by more than noise (the outer half of an anti-aliased edge),
 * the art's pixels beside the paper, and their neighbours that are no closer
 * to the paper. A light area behind a thin ink line gets closer to the paper
 * again, so it stays out and keeps its colour.
 */
function edgePixels(state: Uint8Array, steps: Uint8Array, width: number, height: number): number[] {
  const noise = Math.round(PAPER_NOISE * STEPS);
  const outer: number[] = [];
  const first: number[] = [];
  for (let index = 0; index < state.length; index++) {
    const paper = state[index] === BACKGROUND;
    if (paper && (steps[index] ?? 0) <= noise) continue;
    let across = false;
    forNeighbours(index, width, height, 1, (neighbour) => { across ||= (state[neighbour] === BACKGROUND) !== paper; });
    if (across) (paper ? outer : first).push(index);
  }
  for (const index of [...outer, ...first]) state[index] = EDGE;
  const second: number[] = [];
  for (const index of first) {
    forNeighbours(index, width, height, 1, (neighbour) => {
      if (state[neighbour] === 0 && (steps[neighbour] ?? 0) >= (steps[index] ?? 0)) {
        state[neighbour] = EDGE;
        second.push(neighbour);
      }
    });
  }
  return [...outer, ...first, ...second];
}

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

interface EdgeReading {
  /** How much of the pixel the art covers, 0 to 1. */
  covered: number;
  /** The pixel's colour without the paper in it (sRGB, 0 to 1). */
  colour: readonly number[];
}

const DECONTAMINATE_FROM = 0.5;

/**
 * How much of an edge pixel the art covers, and its colour without the paper:
 * the pixel is read as a mix of the paper and the most distinct colour around
 * it. Below half coverage that colour is taken as it is, since taking the
 * paper out of a faint pixel would magnify its noise. Where the art is itself
 * pale there is no such colour, and the distance from the paper decides alone.
 */
function readEdge(rgba: Uint8ClampedArray, steps: Uint8Array, state: Uint8Array, index: number, width: number, height: number, paper: readonly number[]): EdgeReading {
  let most = index;
  forNeighbours(index, width, height, 2, (neighbour) => {
    if (state[neighbour] !== BACKGROUND && (steps[neighbour] ?? 0) > (steps[most] ?? 0)) most = neighbour;
  });
  const own = [0, 1, 2].map((channel) => (rgba[index * 4 + channel] ?? 0) / 255);
  const art = [0, 1, 2].map((channel) => (rgba[most * 4 + channel] ?? 0) / 255);
  const towardArt = art.map((value, channel) => value - (paper[channel] ?? 0));
  const length = towardArt.reduce((sum, value) => sum + value * value, 0);
  if (length < SEPARABLE * SEPARABLE) {
    const covered = smoothstep(KEY_TOLERANCE, 3 * KEY_TOLERANCE, (steps[index] ?? 0) / STEPS);
    return { covered, colour: covered < DECONTAMINATE_FROM ? art : own };
  }
  const along = towardArt.reduce((sum, value, channel) => sum + value * ((own[channel] ?? 0) - (paper[channel] ?? 0)), 0) / length;
  const covered = Math.min(1, Math.max(0, along));
  if (covered >= 1) return { covered, colour: own };
  if (covered < DECONTAMINATE_FROM) return { covered, colour: art };
  const colour = own.map((value, channel) => Math.min(1, Math.max(0, (paper[channel] ?? 0) + (value - (paper[channel] ?? 0)) / covered)));
  return { covered, colour };
}

/**
 * Makes the paper of `rgba` transparent, in place: paper reached from the
 * border goes, the edge gets the art's coverage with the paper taken out of
 * its colour (no light fringe on a darker backdrop), softened inward by about
 * a pixel. Returns how many pixels became wholly transparent.
 */
export function keyOutPaper(rgba: Uint8ClampedArray, width: number, height: number, paperRgb: number): number {
  const paper = [(paperRgb >> 16) & 255, (paperRgb >> 8) & 255, paperRgb & 255].map((value) => value / 255);
  const steps = distances(rgba, paperRgb);
  const state = floodPaper(steps, width, height);
  const edges = edgePixels(state, steps, width, height);
  const alpha = new Float32Array(state.length).fill(1);
  let keyed = 0;
  for (let index = 0; index < state.length; index++) {
    if (state[index] === BACKGROUND) {
      alpha[index] = 0;
      keyed++;
    }
  }
  const readings = edges.map((index) => readEdge(rgba, steps, state, index, width, height, paper));
  edges.forEach((index, position) => {
    const reading = readings[position];
    if (!reading) return;
    alpha[index] = reading.covered;
    for (let channel = 0; channel < 3; channel++) rgba[index * 4 + channel] = Math.round((reading.colour[channel] ?? 0) * 255);
  });
  // Feather by about a pixel: an edge pixel takes the mean coverage around it, which also smooths the steps noise leaves.
  const feathered = edges.map((index) => {
    let sum = alpha[index] ?? 1;
    let count = 1;
    forNeighbours(index, width, height, 1, (neighbour) => { sum += alpha[neighbour] ?? 1; count++; });
    return sum / count;
  });
  edges.forEach((index, position) => { alpha[index] = feathered[position] ?? 1; });
  for (let index = 0; index < state.length; index++) {
    if (state[index] !== 0) rgba[index * 4 + 3] = Math.round((alpha[index] ?? 1) * (rgba[index * 4 + 3] ?? 255));
  }
  return keyed;
}
