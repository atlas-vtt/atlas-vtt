import { Container, RenderTexture, Sprite, Texture, Ticker, type WebGLRenderer } from 'pixi.js';
import { commands } from 'vitest/browser';
import { generateDungeon } from '../../src/app/dungeons/generate';
import { mapLayout } from '../../src/app/dungeons/render/layoutSize';
import { renderMap } from '../../src/app/dungeons/render/renderMap';
import { DEFAULT_VIEW } from '../../src/app/dungeons/style';
import { dungeonStyle, type DungeonStyleId } from '../../src/app/dungeons/styleCatalog';
import type { SceneWeather } from '../../src/app/lighting/sceneWeather';
import type { GridState } from '../../src/app/types';
import { DEFAULT_SCENE_LIGHTING, type SceneLighting } from '../../src/app/types/lightingTypes';
import { WeatherLayer } from '../../src/app/pixi/weather/WeatherLayer';
import type { WeatherDetail } from '../../src/app/pixi/weather/weatherShader';

/** Where the pictures go, under the project root (the browser may write nowhere else). */
export const WEATHER_OUT = 'out/weather';

/** A generated map painted whole, the ground the weather falls on. */
export interface Ground {
  texture: Texture;
  width: number;
  height: number;
  /** World pixels to a cell. */
  cell: number;
}

/** A generated Forest (seed 404), painted in `look` at `cell` pixels a cell. */
export async function paintedForest(look: DungeonStyleId = 'parchment', cell = 70): Promise<Ground> {
  const model = generateDungeon({ seed: 404, theme: 'forest', tags: ['medium'], floors: 1 });
  const layout = mapLayout(model, cell, DEFAULT_VIEW);
  const canvas = new OffscreenCanvas(layout.widthPx, layout.heightPx);
  renderMap(canvas.getContext('2d')!, model, dungeonStyle(look), DEFAULT_VIEW, { pxPerCell: cell, floor: 0 });
  const bitmap = await createImageBitmap(canvas);
  return { texture: Texture.from(bitmap), width: canvas.width, height: canvas.height, cell };
}

/** A weather layer over a ground, driven by hand: its own store, ticker and clock. */
export interface WeatherStage {
  world: Container;
  layer: WeatherLayer;
  /** Changes the scene's weather, as the GM's control does. */
  setWeather(weather: SceneWeather | null): void;
  setDetail(detail: WeatherDetail): void;
  /** Lets `seconds` of display frames pass, at 60 a second. */
  step(seconds: number): void;
  /** Looks at the world point `centre` at `pixelsPerCell` screen pixels a cell, in a picture of `size`. */
  look(centre: { x: number; y: number }, pixelsPerCell: number, size: { width: number; height: number }): void;
  destroy(): void;
}

export interface StageOptions {
  /** Where the map lies, world pixels; the ground's size, or 4096 square without one. */
  rect?: { x: number; y: number; width: number; height: number };
  /** Whether the map is in view; always, unset. */
  inView?: () => boolean;
  /** Called for every render the layer asks for. */
  onRender?: () => void;
  /** The scene is lit: what glows by itself is kept to the ground the picture beneath it shows. */
  lit?: boolean;
}

export function weatherStage(ground: Ground | null, cell: number, weather: SceneWeather | null, options: StageOptions = {}): WeatherStage {
  const rect = options.rect ?? (ground ? { x: 0, y: 0, width: ground.width, height: ground.height } : { x: 0, y: 0, width: 4096, height: 4096 });
  const lighting: SceneLighting = { ...DEFAULT_SCENE_LIGHTING, enabled: options.lit === true };
  let state: { weather: SceneWeather | null; grid: GridState; lighting: SceneLighting } = { weather, grid: { size: cell } as GridState, lighting };
  const listeners = new Set<(next: typeof state) => void>();
  let now = 1000;
  let detail: WeatherDetail = 2;
  const ticker = new Ticker();
  ticker.autoStart = false;
  const layer = new WeatherLayer({
    store: { getState: () => state, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
    ticker, drawable: true, inView: options.inView ?? (() => true), requestRender: options.onRender ?? (() => undefined), now: () => now, fps: () => 30, detail: () => detail,
  });
  layer.cover({ worldRect: rect, onChange: () => () => undefined });
  const world = new Container();
  if (ground) world.addChild(new Sprite(ground.texture));
  world.addChild(layer.container);
  layer.setMode('play');
  ticker.update(now);
  return {
    world, layer,
    setWeather: (next) => {
      state = { ...state, weather: next };
      for (const listener of listeners) listener(state);
    },
    setDetail: (next) => { detail = next; },
    step: (seconds) => {
      const end = now + seconds * 1000;
      while (now < end - 0.001) { now = Math.min(end, now + 1000 / 60); ticker.update(now); }
    },
    look: (centre, pixelsPerCell, size) => {
      const zoom = pixelsPerCell / cell;
      world.scale.set(zoom);
      world.position.set(size.width / 2 - centre.x * zoom, size.height / 2 - centre.y * zoom);
    },
    destroy: () => { layer.destroy(); ticker.destroy(); world.destroy({ children: true }); },
  };
}

/** The picture of `stage.world` in a target of `size`, cleared to `clear`. */
export function shoot(renderer: WebGLRenderer, stage: WeatherStage, size: { width: number; height: number }, clear: [number, number, number, number] = [0, 0, 0, 0]): Uint8ClampedArray {
  const target = RenderTexture.create({ ...size, antialias: false });
  renderer.render({ container: stage.world, target, clear: true, clearColor: clear });
  const { pixels } = renderer.extract.pixels({ target });
  target.destroy(true);
  return pixels;
}

export async function savePng(pixels: Uint8ClampedArray, size: { width: number; height: number }, name: string): Promise<void> {
  const canvas = new OffscreenCanvas(size.width, size.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size.width, size.height), 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  await commands.writeFile(`${WEATHER_OUT}/${name}.png`, btoa(binary), 'base64');
}
