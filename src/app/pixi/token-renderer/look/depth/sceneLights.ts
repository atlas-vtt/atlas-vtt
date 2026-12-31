import type { Container } from 'pixi.js';
import { sameLights } from '../../../lighting/engine/SceneMaps';
import type { FlickerSample } from '../../../lighting/lightFlicker';
import type { LightingQualitySource, TokenShadows } from '../../../../lighting/lightingQuality';
import { lookSource, type LookSubject } from '../../../../tokenLooks/lookSource';
import type { SceneLights } from './lamps';
import { onProgramsReady, programsReady, programsWarm, warmDepthPrograms } from './programsReady';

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
const shadowWatchers = new Set<() => void>();
/** What a scene was shaded by last: the setting is the device's, so a token in no scene, or not yet, goes by the same. */
let latest: TokenShadows = 'fine';
const tellWatchers = (): void => { for (const watcher of shadowWatchers) watcher(); };

/** How long turning waiting tokens 3D may take in one frame before yielding to the next frame. */
const SLICE_MS = 6;
const readyPending = new Set<() => void>();
const readyRedraws = new Set<() => void>();
let drainingReady = false;
/** Yields until the next painted frame (or 50 ms if the window is hidden and rAF is paused) so timers and input never starve. */
const nextFrame = (): Promise<void> => new Promise((done) => {
  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    if (frame !== null) window.cancelAnimationFrame(frame);
    done();
  };
  const timer = window.setTimeout(finish, 50);
  const frame = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(finish) : null;
});
const tellRedraws = (): void => { for (const redraw of readyRedraws) redraw(); };

async function drainReadyWatchers(): Promise<void> {
  if (drainingReady) return;
  drainingReady = true;
  try {
    let began = performance.now();
    while (readyPending.size > 0) {
      const [watcher] = readyPending;
      readyPending.delete(watcher!);
      if (!shadowWatchers.has(watcher!)) continue;
      try {
        watcher!();
      } catch (error) {
        // One token that cannot be drawn keeps no other from its depth.
        console.error('[Token looks] A token could not be drawn in 3D:', error);
      }
      if (readyPending.size > 0 && performance.now() - began >= SLICE_MS) {
        tellRedraws();
        await nextFrame();
        began = performance.now();
      }
    }
    tellRedraws();
  } finally {
    drainingReady = false;
  }
}

onProgramsReady(() => {
  for (const watcher of shadowWatchers) readyPending.add(watcher);
  void drainReadyWatchers();
});

/** Whether all lights throw one shadow together at `level`. */
export const throwsOne = (level: TokenShadows | null): boolean => level === 'medium' || level === 'coarse';

/** Starts compiling the 3D token programs for `container`'s shadow quality in the background before its tokens finish loading. */
export function warmSceneTokens(container: Container): void {
  const outlines = outlinesOver(container);
  if (outlines) warmDepthPrograms(outlines);
}

/** How the outlines of still tokens under `container` are read at its shadow quality; null where they are drawn flat. */
function outlinesOver(container: Container): 'mapped' | 'combined' | null {
  const level = hasShadowsOver(container) ? shadowsOver(container) : latest;
  return level === 'off' ? null : throwsOne(level) ? 'combined' : 'mapped';
}

/** Starts compiling 3D token shaders ahead when any token of `tokens` has depth on, before its art finishes loading. */
export function warmSceneDepth(container: Container, tokens: Iterable<LookSubject>): void {
  // Asked at every change of the scene's tokens: nothing to look for once the programs are on their way.
  const outlines = outlinesOver(container);
  if (!outlines || programsWarm(outlines)) return;
  for (const token of tokens) {
    if (lookSource.shownLook(token).depth) {
      warmSceneTokens(container);
      return;
    }
  }
}

/** The shadows the tokens drawn anywhere under `scene` throw, by day and in its light. */
export function shadeTokens(scene: Container, level: TokenShadows): void {
  latest = level;
  if (shadows.get(scene) === level) return;
  shadows.set(scene, level);
  tellWatchers();
}

/** The same as `quality` says, now and whenever it changes, until what it returns is called. */
export function shadeTokensBy(scene: Container, quality: LightingQualitySource | undefined, redraw: () => void): () => void {
  if (!quality) return () => undefined;
  const follow = (): void => shadeTokens(scene, quality.current().tokenShadows);
  follow();
  const redrawIfOn = (): void => { if (shadows.get(scene) !== 'off') redraw(); };
  readyRedraws.add(redrawIfOn);
  const stopQuality = quality.onChange(() => { follow(); redraw(); });
  return () => {
    stopQuality();
    readyRedraws.delete(redrawIfOn);
  };
}

/** The shadows a token under `container` throws: its scene's, all where no scene says. */
export function shadowsOver(container: Container): TokenShadows {
  for (let at: Container | null = container; at; at = at.parent) {
    const level = shadows.get(at);
    if (level) return level;
  }
  return 'fine';
}

/** Whether any ancestor of `container` names its token shadows (`shadeTokens`). */
export function hasShadowsOver(container: Container): boolean {
  for (let at: Container | null = container; at; at = at.parent) if (shadows.has(at)) return true;
  return false;
}

/** Whether 3D token shadows are switched off for `container` (as opposed to waiting on background shader compilation). */
export function shadowsOff(container: Container): boolean {
  return (hasShadowsOver(container) ? shadowsOver(container) : latest) === 'off';
}

/**
 * Whether a token in `container`, whose pictures move or not, is drawn flat, whatever its look says: as its scene has it,
 * and where none is above it yet as the device has it, and until the programs that draw it with depth are there.
 */
export function drawsFlat(container: Container, moves: boolean): boolean {
  const level = hasShadowsOver(container) ? shadowsOver(container) : latest;
  return level === 'off' || !programsReady(moves ? 'live' : throwsOne(level) ? 'combined' : 'mapped');
}

/**
 * Watches whether `view` is drawn flat (`drawsFlat`), calling `onChange` when `shadeTokens` changes, when more programs are ready, when `view`'s parent is added to a scene, or on its first render while still unattached.
 */
export function watchFlatShadows(view: Container, onChange: () => void): { sync(detached: boolean): void; stop(): void } {
  let unwatchAdded: (() => void) | null = null;
  let stopped = false;
  const clearAdded = (): void => { unwatchAdded?.(); unwatchAdded = null; };
  // Never remove `onRender` during PIXI's `runOnRender` loop, which iterates `_onRenderContainers` by index.
  const clearOnRender = (): void => { queueMicrotask(() => { if (!stopped && !unwatchAdded) view.onRender = null; }); };
  shadowWatchers.add(onChange);
  return {
    sync(detached: boolean): void {
      clearAdded();
      if (!detached) {
        if (view.onRender) clearOnRender();
        return;
      }
      const parent = view.parent;
      if (parent) {
        const added = (): void => {
          unwatchAdded = null;
          if (hasShadowsOver(view)) view.onRender = null;
          onChange();
        };
        parent.once('added', added);
        unwatchAdded = () => parent.off('added', added);
      }
      view.onRender = () => {
        onChange();
        if (hasShadowsOver(view)) clearOnRender();
      };
    },
    stop(): void {
      stopped = true;
      shadowWatchers.delete(onChange);
      readyPending.delete(onChange);
      clearAdded();
      view.onRender = null;
    },
  };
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
