import { Matrix, UniformGroup, type Container } from 'pixi.js';
import type { FlickerSample } from '../../../lighting/lightFlicker';
import { shapesFrom, type Place } from './carriedLight';
import { Reaches } from './lampReach';
import { DAYLIGHT, LAMP_HEIGHT, LAMP_RISE, lightOn, MAX_LAMPS, type Lamp, type SceneLights, type TokenLight } from './lamps';
import { sceneOver, visibleLights } from './sceneLights';
import { MAX_THROWN, thrownBy } from './thrownShadows';
import type { TokenShadows } from '../../../../lighting/lightingQuality';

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
function burning({ x, y }: Lamp, flame: FlickerSample | undefined): Place {
  const away = Math.max(Math.hypot(x, y), 1e-3);
  const height = LAMP_HEIGHT + LAMP_RISE * away;
  if (!flame) return [x, y, height];
  const aside = ((flame.radiusScale - 1) * FLAME.aside * Math.min(away, 2)) / away;
  return [x - y * aside, y + x * aside, height * (1 + (flame.intensity - 1) * FLAME.taller)];
}

const NO_LAMP = [0, 0, LAMP_HEIGHT, 0] as const;
const NO_SHADOW = [0, 0, 1, 0] as const;

/** Whether any lamp that shapes `light` burns differently between `before` and `after`. */
function flamesChanged(light: TokenLight, before: ReadonlyMap<string, FlickerSample> | null, after: ReadonlyMap<string, FlickerSample> | null): boolean {
  if (before === after) return false;
  for (let i = 0; i < light.lamps.length; i++) {
    const { key } = light.lamps[i]!;
    if (key === null) continue;
    const prev = before?.get(key);
    const next = after?.get(key);
    if (prev !== next && (prev?.intensity !== next?.intensity || prev?.radiusScale !== next?.radiusScale)) return true;
  }
  return false;
}

/** The light on one token as its shader reads it, worked out again only when the token or the scene's lights changed, and moved with the flames. */
export class LampUniforms {
  readonly group = new UniformGroup({
    uSunShare: { value: 1, type: 'f32' },
    /** From the token's middle in radii along the map, the height over it, and the share of the light. */
    uLamps: { value: new Float32Array(4 * MAX_LAMPS), type: 'vec4<f32>', size: MAX_LAMPS },
    uHues: { value: new Float32Array(4 * MAX_LAMPS), type: 'vec4<f32>', size: MAX_LAMPS },
    /** The lights that throw shadows, placed like the lamps, 1 last for each there is; and what of each colour their shadows take. */
    uThrown: { value: new Float32Array(4 * MAX_THROWN), type: 'vec4<f32>', size: MAX_THROWN },
    uTakes: { value: new Float32Array(4 * MAX_THROWN), type: 'vec4<f32>', size: MAX_THROWN },
    /** 1 where the art's shadow falls on its ring and past it too, 0 for on its background alone. */
    uReaching: { value: 1, type: 'f32' },
  });
  private readonly reaches = new Reaches();
  private light: TokenLight = DAYLIGHT;
  private lights: SceneLights | null = null;
  private shown: ReadonlySet<string> | null = null;
  private flames: ReadonlyMap<string, FlickerSample> | null = null;
  private x = NaN;
  private y = NaN;
  private reach = NaN;

  private level: TokenShadows | null = null;

  constructor(private readonly radius: number) {}

  /** Follows the setting, so a lamp entering or leaving the scene never triggers shader compilation. */
  get combined(): boolean {
    return this.level === 'medium' || this.level === 'coarse';
  }

  /** Reads the light on `view`, the token's own, for the picture about to be drawn. */
  follow(view: Container): void {
    const over = sceneOver(view);
    if (!over) return;
    const { level } = over;
    const redone = level !== this.level;
    this.level = level;
    if (!over.lit || !over.scene) {
      if (this.lights || redone) this.show(DAYLIGHT, null);
      this.lights = null;
      return;
    }
    const { lights, texel, picture } = over.lit;
    const { tx, ty, a, b } = placeIn(over.scene, view);
    const reach = this.radius * Math.hypot(a, b);
    const burn = picture.flames();
    const shown = picture.shownLights();
    const same = lights === this.lights && shown === this.shown && tx === this.x && ty === this.y && reach === this.reach;
    if (same && !redone) {
      if (!flamesChanged(this.light, this.flames, burn)) {
        this.flames = burn;
        return;
      }
      this.show(this.light, burn);
      return;
    }
    [this.lights, this.shown, this.x, this.y, this.reach] = [lights, shown, tx, ty, reach];
    const next = same ? this.light : lightOn(visibleLights(over.lit, shown), { x: tx, y: ty }, reach, texel, this.reaches);
    if (next === this.light && !redone && !flamesChanged(next, this.flames, burn)) {
      this.flames = burn;
      return;
    }
    this.show(next, burn);
  }

  private show(light: TokenLight, flames: ReadonlyMap<string, FlickerSample> | null): void {
    [this.light, this.flames] = [light, flames];
    const { uniforms } = this.group;
    uniforms.uSunShare = light.sun;
    uniforms.uReaching = this.level === 'coarse' ? 0 : 1;
    const { uLamps, uHues, uThrown, uTakes } = uniforms;
    const places = light.lamps.map((lamp) => burning(lamp, lamp.key === null ? undefined : flames?.get(lamp.key)));
    // Lamps that shine lie side by side, so the shader stops at the first that does not.
    let slot = 0;
    light.lamps.forEach((lamp, i) => {
      if (lamp.share <= 0) return;
      uLamps.set(shapesFrom(places[i]!), slot * 4);
      uLamps[slot * 4 + 3] = lamp.share;
      uHues.set(lamp.colour, slot * 4);
      slot++;
    });
    for (; slot < MAX_LAMPS; slot++) uLamps.set(NO_LAMP, slot * 4);
    const thrown = thrownBy(light, places, this.level ?? 'fine');
    for (let i = 0; i < MAX_THROWN; i++) {
      const shadow = thrown[i];
      uThrown.set(shadow ? [shadow.x, shadow.y, shadow.height, 1] : NO_SHADOW, i * 4);
      if (shadow) uTakes.set(shadow.takes, i * 4);
    }
    this.group.update();
  }
}
