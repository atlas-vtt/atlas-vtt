import type { TokenShadows } from '../../../../lighting/lightingQuality';
import { lerp } from '../../../../utils/math';
import { eased } from './lightEdge';
import { MAX_LAMPS, SUN_FALL, type TokenLight } from './lamps';

/** Shadows a token throws at most: one of the light from nowhere and one of each lamp. */
export const MAX_THROWN = MAX_LAMPS + 1;
/** How dark a place in the full shade of the light from nowhere is, and of a lamp: some light always comes round. */
const SHADE = { sun: 0.46, lamp: 0.66 } as const;
/**
 * How much higher a lamp hangs for the shadows it throws than for the shape it gives, and that by each radius it is away:
 * they stay with what throws them and can be read, where a low light would lay a whole background in the shade.
 */
const KEY = { times: 1.6, rise: 0.9 } as const;
/**
 * A light over the token itself is most often one it carries. It shines from the token, not down on it: hung above, it
 * would throw the token's own shadow out on every side. So within `from` radii of the middle it rises by up to `rise`
 * more, whose shadow stays under the token, and what is left of that is `dark`.
 */
const CARRIED = { from: 1.4, rise: 9, dark: 0.35 } as const;
/** Where the light from nowhere hangs, in token radii: so far that it falls the same everywhere, and steep enough for short shadows. */
const SUN = { away: 20, height: 46 } as const;
/** How much of a lamp's hue its shadow takes away with its light. */
const HUED = 0.35;

/** How dark the one shadow of lights is that come from opposite sides, by what they would take together. */
const APART = 0.55;

/** A shadow a token throws: the light it is of, from the token's middle in radii, and how much of each colour it takes where it is full. */
export interface Thrown {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly takes: readonly [number, number, number];
}

/** All of `thrown` as one: falling the way they do on the whole, as dark as all together where they fall one way. Nothing jumps as a light comes in or goes. */
function asOne(thrown: readonly Thrown[]): Thrown[] {
  if (thrown.length === 0) return [];
  let [x, y, whole, ways, near] = [0, 0, 0, 0, 0];
  const takes: [number, number, number] = [0, 0, 0];
  for (const shadow of thrown) {
    const strength = shadow.takes[0] + shadow.takes[1] + shadow.takes[2];
    x += (shadow.x / shadow.height) * strength;
    y += (shadow.y / shadow.height) * strength;
    ways += (Math.hypot(shadow.x, shadow.y) / shadow.height) * strength;
    near += strength / shadow.height;
    whole += strength;
    shadow.takes.forEach((take, i) => { takes[i]! += take; });
  }
  // Lights from opposite sides reach into each other's shade: what is dark for all of them is less.
  const agreed = (Math.hypot(x, y) + 0.05 * whole) / (ways + 0.05 * whole);
  const dark = APART + (1 - APART) * agreed;
  // One close lamp throws as it does alone; lights from all sides throw evenly, as from far away.
  const height = whole / (near * agreed + (whole / SUN.height) * (1 - agreed));
  return [{ x: (x / whole) * height, y: (y / whole) * height, height, takes: [takes[0] * dark, takes[1] * dark, takes[2] * dark] }];
}

/** The shadows a token throws in `light`, whose lamps burn at `places`; one alone unless `level` gives every light its own. */
export function thrownBy(light: TokenLight, places: readonly (readonly [x: number, y: number, height: number])[], level: TokenShadows): Thrown[] {
  if (level === 'off') return [];
  const thrown: Thrown[] = [];
  // Beside lamps the rest is light from everywhere more than a sun: its shadow would point at a torch on its far side.
  const dark = SHADE.sun * light.sun ** 2;
  if (dark > 0) thrown.push({ x: -SUN_FALL[0] * SUN.away, y: -SUN_FALL[1] * SUN.away, height: SUN.height, takes: [dark, dark, dark] });
  light.lamps.forEach(({ share, colour: [r, g, b] }, i) => {
    const [x, y, height] = places[i]!;
    const take = (channel: number): number => SHADE.lamp * share * (1 - HUED * (1 - channel));
    if (share <= 0) return;
    const away = Math.hypot(x, y);
    const own = 1 - eased(away / CARRIED.from);
    const left = lerp(1, CARRIED.dark, own);
    thrown.push({ x, y, height: height * KEY.times + away * KEY.rise + own * CARRIED.rise, takes: [take(r) * left, take(g) * left, take(b) * left] });
  });
  // One as faint as this is seen by nobody.
  return level === 'fine' ? thrown.filter(({ takes }) => Math.max(...takes) > 0.004) : asOne(thrown);
}
