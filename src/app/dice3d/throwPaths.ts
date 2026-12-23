import type { DieAnim } from './dieMotion';
import type { DiePlan } from './diceScene';
import { cellOf, finalAxis, fold, spanFor, travelLeft } from './dieTour';

// Compare paths on the same sheet in the DM and player windows. Only the
// chosen directions are carried over to the actual, possibly taller stage.
const SHEET = [2.6, 2.1] as const;
const HZ = 32;

interface Path {
  x: number;
  z: number;
  points: Float32Array;
}

function span(home: number, wall: number, cells: number): number {
  return spanFor(home, wall, Math.abs(cells), cells < 0 ? -1 : 1);
}

// Reflect and exchange the two legs without changing the number of banks,
// launch speed of the spin, or any of the random streams.
function choices(die: DieAnim, frames: number, hidden: boolean): Path[] {
  const { home, tour, radius, delay } = die;
  const x = cellOf(home[0] + tour.spanX, tour.wallX);
  const z = cellOf(home[1] + tour.spanZ, tour.wallZ);
  const wx = SHEET[0] - radius;
  const wz = SHEET[1] - radius;
  const times = Array.from({ length: frames }, (_, i) => {
    const t = i / HZ - delay;
    if (t <= 0) return hidden ? Infinity : 0;
    return 1 - travelLeft(t / tour.duration) ** tour.ease;
  });
  const paths: Path[] = [];
  for (const [a, b] of [[x, z], [z, x]] as const) {
    for (const [u, v] of [[a, b], [a, -b], [-a, b], [-a, -b]] as const) {
      const sx = span(home[0], wx, u);
      const sz = span(home[1], wz, v);
      const points = new Float32Array(2 * frames);
      times.forEach((t, i) => {
        points[2 * i] = t === Infinity ? Infinity : fold(home[0] + sx * t, wx);
        points[2 * i + 1] = t === Infinity ? 0 : fold(home[1] + sz * t, wz);
      });
      paths.push({ x: u, z: v, points });
    }
  }
  return paths;
}

function overlap(a: Path, b: Path, diameter: number): number {
  let cost = 0;
  const limit = diameter ** 2;
  for (let i = 0; i < a.points.length; i += 2) {
    const dx = a.points[i]! - b.points[i]!;
    const dz = a.points[i + 1]! - b.points[i + 1]!;
    const depth = limit - dx * dx - dz * dz;
    if (depth > 0) cost += depth * depth;
  }
  return cost;
}

/** Choose both paths together for a pair. Bound the work for larger pools
 * by fitting each subsequent throw around the paths already chosen. */
export function separatePaths(dice: readonly DieAnim[], plan: readonly DiePlan[]): void {
  if (dice.length < 2) return;
  const frames = Math.ceil(HZ * Math.max(...dice.map((d) => d.delay + d.tour.duration)));
  const selected: Path[] = [];
  const first = choices(dice[0]!, frames, false);
  for (const [i, die] of dice.entries()) {
    if (i === 0) continue;
    const candidates = choices(die, frames, plan[i]?.follows !== undefined);
    let best = Infinity;
    if (i === 1) {
      for (const a of first) for (const b of candidates) {
        const cost = overlap(a, b, dice[0]!.radius + die.radius);
        if (cost < best) {
          best = cost;
          selected[0] = a;
          selected[1] = b;
        }
      }
      continue;
    }
    let choice = candidates[0]!;
    for (const path of candidates) {
      let cost = 0;
      for (const [j, other] of selected.entries()) {
        cost += overlap(path, other, die.radius + dice[j]!.radius);
        if (cost >= best) break;
      }
      if (cost < best) {
        best = cost;
        choice = path;
      }
      if (best === 0) break;
    }
    selected.push(choice);
  }
  selected.forEach(({ x, z }, i) => {
    const { tour, home } = dice[i]!;
    tour.spanX = span(home[0], tour.wallX, x);
    tour.spanZ = span(home[1], tour.wallZ, z);
    tour.rollAxis = finalAxis(tour.spanX, tour.spanZ, x, z);
  });
}
