import { Container, RenderTexture, WebGLRenderer } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { WEATHER_KINDS, type WeatherKind } from '../../src/app/lighting/sceneWeather';
import { LiquidMesh } from '../../src/app/pixi/liquids/LiquidMesh';
import type { WeatherDetail } from '../../src/app/pixi/weather/weatherShader';
import { gpuMs } from './measureEffectsHarness';
import { weatherStage } from './weatherHarness';

/**
 * What the weather's shader costs on the graphics card: a 1920 × 1080 picture covered whole, the
 * most a view can show, at 70 screen pixels a cell, every kind at full density in a gale, at each
 * quality, and embers once more with the mask that keeps their glow to the ground the lighting
 * shows (its copy of the picture beneath included). The shader alone: a weather frame also renders
 * the rest of the stage. Beside each, the same picture covered by a lake of water, whose cost is
 * known on real devices (0.62 / 0.49 / 0.35 ms at High / Balanced / Saver on an M4 Pro): the
 * budget is a share of it, so it holds on any device the test runs on, the software renderer of a
 * machine without a graphics card included. Queries time batches of draws, since one draw is lost
 * in the timer's own noise; without the timer, the least wall time of a batch ended by reading a
 * pixel back is taken. Written to `out/weather/cost.txt`.
 */

const WIDTH = 1920;
const HEIGHT = 1080;
const CELL = 70;
const DRAWS = 8;
const SAMPLES = 7;
const QUALITIES: readonly [string, WeatherDetail][] = [['high', 2], ['balanced', 1], ['saver', 0]];
/**
 * At most this share of the water's cost, at each quality. Measured in the software renderer
 * (2026-12-01), at High: clouds 0.11×, mist 0.19×, embers 0.22× (0.25× masked), snow 0.31×, rain
 * 0.35×, sand 0.41×.
 */
const BUDGET = 0.6;

const median = (samples: number[]): number => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)]!;

interface Timing {
  renderer: WebGLRenderer;
  target: RenderTexture;
  timed: boolean;
}

async function wallMs({ renderer, target }: Timing, draw: () => void): Promise<number> {
  const gl = renderer.gl;
  const pixel = new Uint8Array(4);
  const start = performance.now();
  draw();
  renderer.renderTarget.bind(target, false);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return performance.now() - start;
}

/** Milliseconds a draw of `world` takes, moving it on by `step` between batches. */
async function perDraw(timing: Timing, world: Container, step: () => void): Promise<number> {
  const draw = (): void => {
    for (let k = 0; k < DRAWS; k++) timing.renderer.render({ container: world, target: timing.target, clear: true });
  };
  draw();
  const samples: number[] = [];
  for (let sample = 0; sample < SAMPLES; sample++) {
    step();
    const ms = timing.timed ? await gpuMs(timing.renderer, draw) : await wallMs(timing, draw);
    if (ms !== null) samples.push(ms / DRAWS);
  }
  return timing.timed ? median(samples) : Math.min(...samples);
}

async function waterMs(timing: Timing, detail: WeatherDetail): Promise<number> {
  const half = { x: WIDTH, y: HEIGHT };
  const polygon = [{ x: -half.x, y: -half.y }, { x: half.x, y: -half.y }, { x: half.x, y: half.y }, { x: -half.x, y: half.y }];
  const mesh = new LiquidMesh({ id: 'lake', kind: 'liquid', liquid: 'water', polygon, colors: { surface: '#3a6b8c', deep: '#1c3346', glint: '#d8eef8' }, flow: { x: 1, y: 0 } }, CELL);
  mesh.setDetail(detail);
  const world = new Container();
  world.addChild(mesh.mesh);
  world.position.set(WIDTH / 2, HEIGHT / 2);
  let seconds = 8;
  const ms = await perDraw(timing, world, () => mesh.setTime(seconds += 1 / 30));
  world.destroy();
  mesh.destroy();
  return ms;
}

async function weatherMs(timing: Timing, kind: WeatherKind, detail: WeatherDetail, lit: boolean): Promise<number> {
  const stage = weatherStage(null, CELL, { kind, direction: 120, speed: 1, density: 1 }, { rect: { x: -4000, y: -4000, width: 8000, height: 8000 }, lit });
  stage.setDetail(detail);
  stage.step(2);
  stage.look({ x: 0, y: 0 }, CELL, { width: WIDTH, height: HEIGHT });
  const ms = await perDraw(timing, stage.world, () => stage.step(1 / 30));
  stage.destroy();
  return ms;
}

describe('the cost of a frame of weather', () => {
  it(`draws a 1920 × 1080 picture of each kind for at most ${BUDGET} times what water costs, at every quality`, async () => {
    const renderer = new WebGLRenderer();
    await renderer.init({ width: 64, height: 64, antialias: false, useBackBuffer: true });
    const gl = renderer.gl;
    const timing: Timing = { renderer, target: RenderTexture.create({ width: WIDTH, height: HEIGHT, antialias: false }), timed: gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null };
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = debug ? (gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string) : 'unknown';
    const water = new Map<string, number>();
    for (const [quality, detail] of QUALITIES) water.set(quality, await waterMs(timing, detail));
    const lines = [`water: ${QUALITIES.map(([quality]) => `${quality} ${water.get(quality)!.toFixed(3)} ms`).join(', ')}`];
    const over: string[] = [];
    const sets: [string, WeatherKind, boolean][] = [...WEATHER_KINDS.map((kind): [string, WeatherKind, boolean] => [kind, kind, false]), ['embers, masked', 'embers', true]];
    for (const [name, kind, lit] of sets) {
      const times: string[] = [];
      for (const [quality, detail] of QUALITIES) {
        const ms = await weatherMs(timing, kind, detail, lit);
        const share = ms / water.get(quality)!;
        times.push(`${quality} ${ms.toFixed(3)} ms (${share.toFixed(2)}× water)`);
        if (share > BUDGET) over.push(`${name} at ${quality}: ${share.toFixed(2)}× water`);
      }
      lines.push(`${name}: ${times.join(', ')}`);
    }
    await commands.writeFile('out/weather/cost.txt', `${WIDTH}x${HEIGHT} covered, ${CELL} px a cell, ${timing.timed ? 'GPU timer, median' : 'wall time, least'} of ${SAMPLES} batches of ${DRAWS} (${gpu}):\n${lines.join('\n')}\n`);
    timing.target.destroy(true);
    renderer.destroy();
    expect(over).toEqual([]);
  });
});
