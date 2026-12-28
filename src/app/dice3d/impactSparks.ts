import type { DieAnim, DieImpact } from './dieMotion';
import type { Vec3 } from './vectorMath';
import type { SparkBurst } from './sparks';

export type Crit = 'high' | 'low' | null;

const EMBER = {
  wall: { hot: 0xffedb5, cool: 0xe48632 },
  land: { hot: 0xffedb5, cool: 0xe58936 },
  high: { hot: 0xfff8d7, cool: 0xeda941 },
  low: { hot: 0xffab78, cool: 0x9c3821 },
} as const;

export function wallSparks(die: DieAnim, hit: DieImpact, point: Vec3): SparkBurst {
  const scale = Math.sqrt(die.radius / 0.92);
  const energy = hit.strength;
  const [nx, , nz] = hit.normal;
  // A glancing impact carries the spray along the rail. The bright centre
  // stays just inside the rim so perspective cannot clip it off the sheet.
  const along = (die.v[0] * nz - die.v[2] * nx) / (Math.hypot(die.v[0], die.v[2]) || 1);
  return {
    kind: 'wall',
    count: Math.round((10 + energy * 21) * scale),
    at: [point[0] + nx * 0.014, point[1], point[2] + nz * 0.014],
    dir: [nx, 0, nz],
    drift: along,
    shell: 0.042 * scale,
    speed: (3.4 + energy * 5.2) * scale,
    drag: 6.6,
    life: 0.16 + energy * 0.165,
    size: (0.087 + energy * 0.052) * scale,
    ...EMBER.wall,
    gravity: 8,
  };
}

export function landingSparks(die: DieAnim, crit: Crit): SparkBurst {
  const axis = die.landing?.axis ?? die.tour.rollAxis;
  const grand = crit === 'high';
  const low = crit === 'low';
  const scale = Math.sqrt(die.radius / 0.92);
  return {
    kind: 'landing',
    spread: grand ? Math.PI : 1.15 + Math.random() * 0.85,
    count: Math.round((grand ? 74 : low ? 19 : 26) * scale),
    at: [die.p[0], die.p[1], die.p[2]],
    dir: [-axis[2], 0, axis[0]],
    drift: Math.sign(die.w[1]) || 1,
    shell: die.radius * 0.91,
    speed: (grand ? 6.6 : low ? 3.4 : 4.1) * scale,
    drag: grand ? 4.1 : 5.3,
    life: grand ? 0.87 : low ? 0.36 : 0.48,
    size: (grand ? 0.12 : 0.104) * scale,
    ...(grand ? EMBER.high : low ? EMBER.low : EMBER.land),
    gravity: low ? 12 : grand ? 1.4 : 6,
  };
}
