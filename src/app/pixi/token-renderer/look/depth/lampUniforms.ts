import { Matrix, UniformGroup, type Container } from 'pixi.js';
import type { FlickerSample } from '../../../lighting/lightFlicker';
import { Reaches } from './lampReach';
import { DAYLIGHT, LAMP_HEIGHT, LAMP_RISE, lightOn, MAX_LAMPS, type Lamp, type SceneLights, type TokenLight } from './lamps';
import { lightingOver } from './sceneLights';

const placed = new Matrix();

/** Where `view`'s middle lies in `scene`, as it is now: PIXI works its own matrices out only after `onRender`. */
function placeIn(scene: Container, view: Container): Matrix {
  placed.identity();
  for (let at: Container | null = view; at && at !== scene; at = at.parent) {
    at.updateLocalTransform();
    placed.prepend(at.localTransform);
  }
  return placed;
}

/** A flame that burns up stands taller, by this much of its brightness, and one that spreads leans aside, by this many radii of its spread: so shadows breathe with the light one sees. */
const FLAME = { taller: 0.5, aside: 1.4 } as const;

/** Where a lamp stands while its flame burns as `flame` says: from the token's middle, and its height. */
function burning({ x, y }: Lamp, flame: FlickerSample | undefined): [number, number, number] {
  const away = Math.max(Math.hypot(x, y), 1e-3);
  const height = LAMP_HEIGHT + LAMP_RISE * away;
  if (!flame) return [x, y, height];
  const aside = ((flame.radiusScale - 1) * FLAME.aside * Math.min(away, 2)) / away;
  return [x - y * aside, y + x * aside, height * (1 + (flame.intensity - 1) * FLAME.taller)];
}

/** The light on one token as its shader reads it, worked out again only when the token or the scene's lights changed, and moved with the flames. */
export class LampUniforms {
  readonly group = new UniformGroup({
    uSunShare: { value: 1, type: 'f32' },
    /** From the token's middle in radii along the map, the height over it, and the share of the light. */
    uLamps: { value: new Float32Array(4 * MAX_LAMPS), type: 'vec4<f32>', size: MAX_LAMPS },
    uHues: { value: new Float32Array(4 * MAX_LAMPS), type: 'vec4<f32>', size: MAX_LAMPS },
  });
  private readonly reaches = new Reaches();
  private light: TokenLight = DAYLIGHT;
  private lights: SceneLights | null = null;
  private shown: ReadonlySet<string> | null = null;
  private flames: ReadonlyMap<string, FlickerSample> | null = null;
  private x = NaN;
  private y = NaN;
  private reach = NaN;

  constructor(private readonly radius: number) {}

  /** Reads the light on `view`, the token's own, for the picture about to be drawn. */
  follow(view: Container): void {
    const over = lightingOver(view);
    if (!over) {
      if (this.lights) this.show(DAYLIGHT, null);
      this.lights = null;
      return;
    }
    const { lights, texel, picture } = over.lit;
    const { tx, ty, a, b } = placeIn(over.scene, view);
    const reach = this.radius * Math.hypot(a, b);
    const burn = picture.flames();
    const shown = picture.shownLights();
    const same = lights === this.lights && shown === this.shown && tx === this.x && ty === this.y && reach === this.reach;
    if (same && (burn === this.flames || this.light.lamps.length === 0)) return;
    [this.lights, this.shown, this.x, this.y, this.reach] = [lights, shown, tx, ty, reach];
    const seen = shown ? { ...lights, lights: lights.lights.filter(({ key, darkness }) => darkness || shown.has(key)) } : lights;
    this.show(same ? this.light : lightOn(seen, { x: tx, y: ty }, reach, texel, this.reaches), burn);
  }

  private show(light: TokenLight, flames: ReadonlyMap<string, FlickerSample> | null): void {
    [this.light, this.flames] = [light, flames];
    const { uniforms } = this.group;
    uniforms.uSunShare = light.sun;
    for (let i = 0; i < MAX_LAMPS; i++) {
      const lamp = light.lamps[i];
      uniforms.uLamps.set(lamp ? [...burning(lamp, lamp.key === null ? undefined : flames?.get(lamp.key)), lamp.share] : [0, 0, LAMP_HEIGHT, 0], i * 4);
      if (lamp) uniforms.uHues.set(lamp.colour, i * 4);
    }
    this.group.update();
  }
}
