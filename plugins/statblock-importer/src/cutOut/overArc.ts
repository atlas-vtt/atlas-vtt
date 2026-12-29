import type { Mask } from './cutOut';

/**
 * Where a figure comes out over its token's ring: the slice in which a head, a wing or a weapon rises past the ring and
 * ends, and out of which what merely goes on (a body, legs, a figure cut off by its page) stays cut by the ring. Pure.
 */

/** A slice around the ring's middle: toward `at`, degrees clockwise from the top, and `width` degrees wide; as Atlas stores it. */
export interface Arc {
  readonly at: number;
  readonly width: number;
}

/** The token's ring over the mask, in its pixels: the art shows within `opening`, and `outer` is the ring's outer edge. */
export interface RingOver {
  readonly x: number;
  readonly y: number;
  readonly opening: number;
  readonly outer: number;
}

const STEP = 5;
const AROUND = 360 / STEP;
/** Rays are read this many to a step, so a spear between two directions is seen. */
const RAYS = 5;
/** Art that reaches less far than this into the ring's band or past it, by the ring's radius, is not worth opening the ring for. */
const LEAST_OUT = 0.07;
/** What reaches this far past the opening is taken for the rest of a body that goes on, unless it is slender. */
const FAR_OUT = 0.9;
/** A gap this long, by the ring's radius, ends what comes out: beyond it lies something of its own. */
const GAP = 0.12;
const LEAST_WIDTH = 30;
/** Art this far past the opening, by the ring's radius, has come out as well as it can. */
const WELL_OUT = 0.5;
const FULL = 360;
/** From this share of all directions on, a slice is opened all the way round: a notch would be all that is left. */
const NEARLY_ALL = 0.9;
/** Both ends of a slice should lie where no art crosses the ring, or its cut shows: what an end through solid art costs. */
const CUT_COST = 5;
/** A piece adrift smaller than this square, by the ring's radius, is a spark or a speck and may show. */
const CRUMB = 0.08;
/** The share of directions a figure comes out in on all sides. */
const MOSTLY = 0.4;
/** So often a slice that lets something adrift out is looked for anew without those directions. */
const ROUNDS = 6;
/** What every direction opened costs, so a slice is no wider than what comes out. */
const WIDTH_COST = 0.04;

interface Direction {
  /** How much opening the ring here is worth; below zero where it lets out what should stay in. */
  readonly worth: number;
  /** How much art an end of a slice would cut through here, on the ring and past it, 0 to 1. */
  readonly cuts: number;
  /** How far past the opening the art comes, by the ring's radius; `Infinity` where it goes on to the picture's border. */
  readonly out: number;
}

/** Up is where heads and weapons rise; what comes out below is mostly legs and ground, which a ring should hold. */
function upness(degrees: number): number {
  const up = Math.cos((degrees * Math.PI) / 180);
  return up >= 0 ? 0.6 + 0.4 * up : 0.6 + 1.5 * up;
}

function directionAt(mask: Mask, ring: RingOver, degrees: number): Direction {
  let out = 0;
  let cuts = 0;
  let ended = true;
  for (let ray = 0; ray < RAYS; ray++) {
    const angle = ((degrees + (ray / RAYS - 0.5) * STEP) * Math.PI) / 180;
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
    let last = ring.opening;
    let covered = 0;
    for (let r = ring.opening * 0.97; ; r++) {
      const x = Math.round(ring.x + dx * r);
      const y = Math.round(ring.y + dy * r);
      if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) {
        if (r - last < ring.outer * GAP) ended = false;
        break;
      }
      const solid = mask.data[y * mask.width + x]! > 127;
      if (r - last > ring.outer * GAP && r > ring.outer) break;
      if (solid) {
        covered++;
        last = r;
      }
    }
    out = Math.max(out, last - ring.opening);
    cuts += Math.min(1, covered / (ring.outer - ring.opening)) / RAYS;
  }
  const far = Math.max(0, out) / ring.outer;
  if (far < LEAST_OUT) return { worth: 0, cuts, out: far };
  const gain = Math.min(1, far / WELL_OUT);
  const lean = upness(degrees);
  return { worth: !ended ? -1.5 : far > FAR_OUT ? -0.5 : gain * lean, cuts, out: ended ? far : Infinity };
}

/** The slice worth most, by what each direction is worth; `null` where none is worth anything. */
function bestSlice(directions: readonly Direction[]): Arc | null {
  const opened = (step: number): Direction => directions[((step % AROUND) + AROUND) % AROUND]!;
  if (!directions.some(({ worth }) => worth > 0)) return null;
  let best = { value: 0, start: 0, steps: 0 };
  for (let start = 0; start < AROUND; start++) {
    let value = -CUT_COST * opened(start - 1).cuts;
    for (let steps = 1; steps < AROUND; steps++) {
      value += opened(start + steps - 1).worth - WIDTH_COST;
      const whole = value - CUT_COST * opened(start + steps).cuts;
      if (steps * STEP >= LEAST_WIDTH && whole > best.value) best = { value: whole, start, steps };
    }
  }
  const round = directions.reduce((sum, { worth }) => sum + worth - WIDTH_COST, 0);
  if (round > best.value || best.steps >= AROUND * NEARLY_ALL) return round > 0 ? { at: 0, width: FULL } : null;
  if (best.steps === 0) return null;
  const width = best.steps * STEP;
  return { at: ((best.start - 0.5) * STEP + width / 2 + FULL) % FULL, width };
}

const stepOf = (dx: number, dy: number): number => Math.round((Math.atan2(dx, -dy) * 180) / Math.PI / STEP + AROUND) % AROUND;

/** How many pixels of art `arc` lets out in each direction that hang on nothing within the ring: they would float beside the token. */
function adrift(mask: Mask, ring: RingOver, arc: Arc): Uint32Array {
  const { width, height, data } = mask;
  const half = arc.width / 2;
  const [OUT, HELD] = [1, 2];
  const state = new Uint8Array(width * height);
  const reached: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (data[at]! <= 127) continue;
      const [dx, dy] = [x - ring.x, y - ring.y];
      const from = Math.hypot(dx, dy);
      if (from < ring.opening - 1) continue;
      const turn = Math.abs((((Math.atan2(dx, -dy) * 180) / Math.PI - arc.at + 540) % FULL) - 180);
      if (turn > half) continue;
      state[at] = OUT;
      if (from <= ring.opening + 1) {
        state[at] = HELD;
        reached.push(at);
      }
    }
  }
  while (reached.length > 0) {
    const at = reached.pop()!;
    const x = at % width;
    for (let ny = Math.max(0, (at - x) / width - 1); ny <= Math.min(height - 1, (at - x) / width + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        const next = ny * width + nx;
        if (state[next] !== OUT) continue;
        state[next] = HELD;
        reached.push(next);
      }
    }
  }
  const counts = new Uint32Array(AROUND);
  for (let at = 0; at < state.length; at++) if (state[at] === OUT) counts[stepOf((at % width) - ring.x, Math.floor(at / width) - ring.y)]!++;
  return counts;
}

/** A figure a little larger than its ring on all sides (a spider, a blob) sits on it whole. */
function sitsOnRing(directions: readonly Direction[]): boolean {
  const around = directions.filter(({ out }) => out >= LEAST_OUT).length;
  return around >= directions.length * MOSTLY && directions.every(({ out }) => out <= WELL_OUT);
}

/** The slice that shows most of what rises over the ring; `null` where nothing worth it does. */
export function arcOver(mask: Mask, ring: RingOver): Arc | null {
  let directions = Array.from({ length: AROUND }, (_, step) => directionAt(mask, ring, step * STEP));
  if (sitsOnRing(directions)) return { at: 0, width: FULL };
  const crumb = (ring.outer * CRUMB) ** 2;
  for (let round = 0; round < ROUNDS; round++) {
    const arc = bestSlice(directions);
    if (!arc) return null;
    const loose = adrift(mask, ring, arc);
    if (loose.reduce((sum, each) => sum + each, 0) <= crumb) return arc;
    directions = directions.map((direction, step) => (loose[step]! > 0 ? { ...direction, worth: Math.min(direction.worth, 0) - 1 } : direction));
  }
  return null;
}
