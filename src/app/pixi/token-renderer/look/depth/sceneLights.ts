import type { Container } from 'pixi.js';
import { sameLights } from '../../../lighting/engine/SceneMaps';
import type { FlickerSample } from '../../../lighting/lightFlicker';
import type { LightingQualitySource, TokenShadows } from '../../../../lighting/lightingQuality';
import type { SceneLights } from './lamps';

/** What draws a scene's light, as far as its tokens ask it. */
export interface LightPicture {
  /** How each flame burns in the picture being drawn, by its light's key; null while all burn steadily. */
  flames(): ReadonlyMap<string, FlickerSample> | null;
  /** The lights it shows, by their keys, the same set while they stay; null for all: what a map does not show, a token must not tell of. */
  shownLights(): ReadonlySet<string> | null;
  /** World pixels a texel of its light map is wide. */
  readonly texel: number;
}

/** The lighting of a scene as its tokens take it. */
export interface LitScene {
  readonly lights: SceneLights;
  readonly texel: number;
  readonly picture: LightPicture;
  /** Filtered `lights` for the last `shown` set, shared across every token in the scene. */
  shownCache?: { readonly shown: ReadonlySet<string>; readonly lights: SceneLights } | undefined;
}

/** `lit.lights` limited to the lights `shown` includes (and all darknesses), cached once per `(lit, shown)` across all tokens. */
export function visibleLights(lit: LitScene, shown: ReadonlySet<string> | null): SceneLights {
  if (!shown) return lit.lights;
  if (lit.shownCache?.shown === shown) return lit.shownCache.lights;
  const all = lit.lights.lights;
  let allShown = true;
  for (let i = 0; i < all.length; i++) {
    const light = all[i]!;
    if (!light.darkness && !shown.has(light.key)) {
      allShown = false;
      break;
    }
  }
  const lights = allShown ? lit.lights : { ...lit.lights, lights: all.filter(({ key, darkness }) => darkness || shown.has(key)) };
  lit.shownCache = { shown, lights };
  return lights;
}

const lit = new WeakMap<Container, LitScene>();
const STEADY: LightPicture = Object.freeze({ flames: () => null, shownLights: () => null, texel: 1 });

type Zones = SceneLights['zones'];
const sameZones = (a: Zones = [], b: Zones = []): boolean => a === b || (a.length === b.length
  && a.every((zone, i) => zone.polygon === b[i]!.polygon && zone.ambient === b[i]!.ambient && zone.ambientColor === b[i]!.ambientColor && zone.soft === b[i]!.soft));

/**
 * Lights the tokens drawn anywhere under `scene`, whose coordinates are the lights', as the lighting engine lights it;
 * null where it has no lighting. The same lights again keep the object a token knows by that nothing changed for it.
 */
export function lightTokens(scene: Container, lights: SceneLights | null, picture: LightPicture = STEADY): void {
  if (!lights) {
    lit.delete(scene);
    return;
  }
  const { texel } = picture;
  const known = lit.get(scene);
  const before = known?.lights;
  const same = before && known.texel === texel && known.picture === picture && before.walls === lights.walls && before.ambient === lights.ambient && before.ambientColor === lights.ambientColor && sameZones(before.zones, lights.zones) && sameLights(before.lights, lights.lights);
  if (!same) lit.set(scene, { lights, texel, picture });
}

const shadows = new WeakMap<Container, TokenShadows>();

/** The shadows the tokens drawn anywhere under `scene` throw, by day and in its light. */
export const shadeTokens = (scene: Container, level: TokenShadows): void => { shadows.set(scene, level); };

/** The same as `quality` says, now and whenever it changes, until what it returns is called. */
export function shadeTokensBy(scene: Container, quality: LightingQualitySource | undefined, redraw: () => void): () => void {
  if (!quality) return () => undefined;
  const follow = (): void => shadeTokens(scene, quality.current().tokenShadows);
  follow();
  return quality.onChange(() => { follow(); redraw(); });
}

/** The shadows a token under `container` throws: its scene's, all where no scene says. */
export function shadowsOver(container: Container): TokenShadows {
  for (let at: Container | null = container; at; at = at.parent) {
    const level = shadows.get(at);
    if (level) return level;
  }
  return 'fine';
}

/** What lights the tokens under `container`: the nearest scene it stands in, and its lighting. */
export function lightingOver(container: Container): { scene: Container; lit: LitScene } | null {
  for (let at: Container | null = container; at; at = at.parent) {
    const found = lit.get(at);
    if (found) return { scene: at, lit: found };
  }
  return null;
}

/** Lighting and shadow quality over `container` in one walk; null when `container` or an ancestor is hidden or culled. */
export function sceneOver(container: Container): { scene: Container | null; lit: LitScene | null; level: TokenShadows } | null {
  let scene: Container | null = null;
  let foundLit: LitScene | null = null;
  let level: TokenShadows | undefined;
  for (let at: Container | null = container; at; at = at.parent) {
    if (!at.visible || !at.renderable || at.alpha <= 0) return null;
    if (!foundLit) {
      const entry = lit.get(at);
      if (entry) {
        scene = at;
        foundLit = entry;
      }
    }
    level ??= shadows.get(at);
  }
  return { scene, lit: foundLit, level: level ?? 'fine' };
}
