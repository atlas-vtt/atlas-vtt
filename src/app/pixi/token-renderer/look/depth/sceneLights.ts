import type { Container } from 'pixi.js';
import { ambientAt } from '../../../../vision/lightLevels';
import type { AmbientLight } from '../../../../vision/sight';
import type { EngineLight } from '../../../lighting/engine/types';
import type { SceneLights } from './lamps';

const lit = new WeakMap<Container, { lights: SceneLights; ambient: AmbientLight }>();

/**
 * Lights the tokens drawn anywhere under `scene` as the lighting engine lights it; null where it has no lighting. The
 * same lights again keep the object `lightsOver` hands out, by which a token knows that nothing changed for it.
 */
export function lightTokens(scene: Container, lights: readonly EngineLight[] | null, ambient?: AmbientLight): void {
  if (!lights || !ambient) {
    lit.delete(scene);
    return;
  }
  const before = lit.get(scene);
  if (before?.ambient === ambient && before.lights.lights.length === lights.length && before.lights.lights.every((light, i) => light === lights[i])) return;
  lit.set(scene, { ambient, lights: { lights, ambientAt: (point) => ambientAt(point, ambient) } });
}

/** What lights the tokens under `container`: the lights of the nearest scene it stands in. */
export function lightsOver(container: Container): SceneLights | null {
  for (let at: Container | null = container; at; at = at.parent) {
    const scene = lit.get(at);
    if (scene) return scene.lights;
  }
  return null;
}
