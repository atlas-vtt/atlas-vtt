import type { Container } from 'pixi.js';
import { sameLights } from '../../../lighting/engine/SceneMaps';
import type { FlickerSample } from '../../../lighting/lightFlicker';
import type { SceneLights } from './lamps';

/** The lighting of a scene as its tokens take it: its lights, and how each flame burns in the picture being drawn, by its key; null while all burn steadily. */
export interface LitScene {
  readonly lights: SceneLights;
  readonly flames: () => ReadonlyMap<string, FlickerSample> | null;
}

const lit = new WeakMap<Container, LitScene>();
const steady = (): null => null;

/**
 * Lights the tokens drawn anywhere under `scene`, whose coordinates are the lights', as the lighting engine lights it;
 * null where it has no lighting. The same lights again keep the object a token knows by that nothing changed for it.
 */
export function lightTokens(scene: Container, lights: SceneLights | null, flames: LitScene['flames'] = steady): void {
  if (!lights) {
    lit.delete(scene);
    return;
  }
  const before = lit.get(scene)?.lights;
  const same = before && before.ambient === lights.ambient && before.ambientColor === lights.ambientColor && before.zones === lights.zones && sameLights(before.lights, lights.lights);
  if (!same) lit.set(scene, { lights, flames });
}

/** What lights the tokens under `container`: the nearest scene it stands in, and its lighting. */
export function lightingOver(container: Container): { scene: Container; lit: LitScene } | null {
  for (let at: Container | null = container; at; at = at.parent) {
    const found = lit.get(at);
    if (found) return { scene: at, lit: found };
  }
  return null;
}
