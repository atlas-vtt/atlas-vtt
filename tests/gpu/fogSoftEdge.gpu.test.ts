import '../setup/obsidianDom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetBlurWay } from '../../src/app/pixi/fog/drawBlurred';
import { FogCanvasCompositor } from '../../src/app/pixi/fog/FogCanvasCompositor';
import type { FogRectangleFill } from '../../src/app/types/fogTypes';
import { fogScenes } from '../helpers/fogCoverageScene';

const SIDE = 256;
/** The blur's deviation in these tests; edges are set three times as wide (`fogEdgeBlur`). */
const EDGE = 40;
const owned: FogCanvasCompositor[] = [];

function rect(id: string, timestamp: number, x: number, y: number, width: number, height: number, isErasing = false): FogRectangleFill {
  return { id, timestamp, kind: 'fog', type: 'rectangle', x, y, width, height, isErasing };
}

function compositor(edge = EDGE): FogCanvasCompositor {
  const made = new FogCanvasCompositor({ x: 0, y: 0, width: SIDE, height: SIDE }, 1);
  made.setEdgeWidth(edge * 3);
  owned.push(made);
  return made;
}

function alphas(c: FogCanvasCompositor): Uint8ClampedArray {
  const image = c.getCanvas().getContext('2d')!.getImageData(0, 0, SIDE, SIDE).data;
  return image.filter((_, i) => i % 4 === 3);
}

const alphaAt = (pixels: Uint8ClampedArray, x: number, y: number): number => pixels[y * SIDE + x]!;

describe('a soft fog edge', () => {
  afterEach(() => {
    for (const c of owned.splice(0)) c.destroy();
  });

  it('fades the fog over the edge, from solid to open, both ways of its outline', () => {
    const c = compositor();
    expect(c.composite({ paint: rect('paint', 1, 0, 0, SIDE / 2, SIDE) })).toBe(true);
    const fog = alphas(c);
    const row = Array.from({ length: SIDE }, (_, x) => alphaAt(fog, x, SIDE / 2));
    expect(row[0]).toBe(255);
    expect(row[SIDE - 1]).toBe(0);
    expect(Math.abs(row[SIDE / 2]! - 127)).toBeLessThan(8);
    for (let x = 1; x < SIDE; x++) expect(row[x]!).toBeLessThanOrEqual(row[x - 1]!);
    // Within a blur's reach of the outline it is in between, and solid or open beyond it
    expect(row[SIDE / 2 - EDGE]!).toBeGreaterThan(127);
    expect(row[SIDE / 2 - EDGE]!).toBeLessThan(255);
    expect(row[SIDE / 2 - 3 * EDGE]).toBe(255);
    expect(row[SIDE / 2 + 3 * EDGE]).toBe(0);
  });

  // Blurred as it is, the fog fades into the nothing past the map, and players see the rim of a map fogged whole
  it('keeps a map fogged whole opaque up to its own edges and corners', () => {
    const c = compositor();
    c.composite({ paint: rect('paint', 1, 0, 0, SIDE, SIDE) });
    const fog = alphas(c);
    expect(fog.every((alpha) => alpha === 255)).toBe(true);
  });

  // The canvas is larger than the map: fog painted up to the map's edge has open canvas beyond it
  it.each([[0.5, 0], [0.5, 1], [1, 0]])('takes the map\'s edge for the edge, not the canvas\' (scale %s, map offset %s)', (scale, offset) => {
    const margin = 64;
    const side = 128 + offset;
    const c = new FogCanvasCompositor({ x: -margin, y: -margin, width: side + 2 * margin, height: side + 2 * margin }, scale);
    owned.push(c);
    c.setEdgeWidth(EDGE * 3, () => ({ x: offset, y: offset, width: 128, height: 128 }));
    c.composite({ paint: rect('paint', 1, offset, offset, 128, 128) });
    const canvas = c.getCanvas();
    const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    const at = (worldX: number, worldY: number): number =>
      image[(Math.floor((worldY + margin) * scale) * canvas.width + Math.floor((worldX + margin) * scale)) * 4 + 3]!;
    for (let i = 0; i < 128; i += 4) {
      for (const [x, y] of [[i, 0], [i, 127], [0, i], [127, i]] as const) expect(at(x + offset, y + offset)).toBe(255);
    }
  });

  it('leaves fog erased up to the map\'s edge open there, not fading in from beyond it', () => {
    const c = compositor();
    c.composite({ paint: rect('paint', 1, 0, 0, SIDE, SIDE), hole: rect('hole', 2, 0, 0, SIDE / 2, SIDE, true) });
    const fog = alphas(c);
    expect(alphaAt(fog, 0, SIDE / 2)).toBe(0);
    expect(alphaAt(fog, SIDE - 1, SIDE / 2)).toBe(255);
  });

  it('draws as a hard edge did at width 0, and after being switched off', () => {
    const ops = { paint: rect('paint', 1, 40, 40, 100, 100) };
    const hard = compositor(0);
    hard.composite(ops);
    const switched = compositor();
    switched.composite(ops);
    expect(alphas(switched)).not.toEqual(alphas(hard));
    switched.setEdgeWidth(0);
    switched.composite(ops);
    expect(alphas(switched)).toEqual(alphas(hard));
  });

  it('still covers the whole canvas, unblurred, where the geometry cannot be read', () => {
    const c = compositor();
    expect(c.composite({ broken: rect('broken', 1, Number.NaN, 0, 10, 10) })).toBe(false);
    expect(alphas(c).every((alpha) => alpha === 255)).toBe(true);
  });

  it('follows a canvas that changes size', () => {
    const c = compositor();
    c.composite({ paint: rect('paint', 1, 0, 0, SIDE, SIDE) });
    c.updateBounds({ x: 0, y: 0, width: SIDE, height: SIDE / 2 });
    c.composite({ paint: rect('paint', 1, 0, 0, SIDE, SIDE / 2) });
    const image = c.getCanvas().getContext('2d')!.getImageData(0, 0, SIDE, SIDE / 2).data;
    expect(image.filter((_, i) => i % 4 === 3).every((alpha) => alpha === 255)).toBe(true);
  });
});

// Safari's canvas has no filter; its fog must fade as every other browser's
describe('a soft fog edge where the canvas has no filter', () => {
  const filter = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'filter')!;
  const without = (): void => {
    delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter;
    forgetBlurWay();
  };
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', filter);
    forgetBlurWay();
    for (const c of owned.splice(0)) c.destroy();
  });
  const ops = { paint: rect('paint', 1, 0, 0, SIDE, SIDE), hole: rect('hole', 2, 60, 80, 90, 70, true) };
  const drawn = (edge: number): Uint8ClampedArray => {
    const c = compositor(edge);
    c.composite(ops);
    return alphas(c);
  };

  const mostApart = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => a.reduce((most, alpha, i) => Math.max(most, Math.abs(alpha - b[i]!)), 0);

  // The filter of a wide blur is Chromium's own approximation, some 5 % off the true fade at its worst
  it.each([[1.5, 3], [5, 14], [12, 14], [40, 14]])('fades as with the filter (blur %s)', (edge, most) => {
    const filtered = drawn(edge);
    without();
    const shadowed = drawn(edge);
    expect(mostApart(filtered, shadowed)).toBeLessThanOrEqual(most);
    expect(shadowed.some((alpha) => alpha > 20 && alpha < 235)).toBe(true);
  });

  it.each([5, 12, 40])('fades as a normal distribution does (blur %s)', (edge) => {
    without();
    const c = compositor(edge);
    c.composite({ paint: rect('paint', 1, 0, 0, SIDE / 2, SIDE) });
    const fog = alphas(c);
    // The share of the distribution past each pixel's middle, summed in tenths of a pixel
    const past = (from: number): number => {
      let sum = 0;
      for (let at = from; at < from + 6 * edge + SIDE; at += 0.1) sum += Math.exp(-(at * at) / (2 * edge * edge));
      return (sum * 0.1) / (edge * Math.sqrt(2 * Math.PI));
    };
    for (let x = 4; x < SIDE; x += 4) expect(Math.abs(alphaAt(fog, x, SIDE / 2) - 255 * past(x + 0.5 - SIDE / 2)), `${x}`).toBeLessThan(8);
  });

  it('fades by the shadow where the filter is there and blurs nothing', () => {
    const filtered = drawn(3);
    Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', { configurable: true, get: () => 'none', set: () => undefined });
    forgetBlurWay();
    expect(mostApart(filtered, drawn(3))).toBeLessThanOrEqual(3);
  });

  // Safari has drawn a shadow whose blur is past 8 narrower than asked
  it.each([5, 40])('asks no shadow for a wide blur (blur %s)', (edge) => {
    without();
    const setter = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'shadowBlur')!.set!;
    const asked: number[] = [];
    vi.spyOn(CanvasRenderingContext2D.prototype, 'shadowBlur', 'set').mockImplementation(function (this: CanvasRenderingContext2D, value: number) {
      asked.push(value);
      setter.call(this, value);
    });
    expect(drawn(edge).some((alpha) => alpha > 20 && alpha < 235)).toBe(true);
    expect(Math.max(...asked)).toBeLessThanOrEqual(8);
  });

  it('keeps the fog whole with a hard edge where the shadow does not blur either', () => {
    const hard = drawn(0);
    without();
    vi.spyOn(CanvasRenderingContext2D.prototype, 'shadowBlur', 'set').mockImplementation(() => undefined);
    const fog = drawn(12);
    expect(fog.reduce((sum, alpha) => sum + alpha, 0)).toBeGreaterThanOrEqual(hard.reduce((sum, alpha) => sum + alpha, 0) * 0.99);
    expect(fog.filter((alpha) => alpha > 20 && alpha < 235).length).toBe(0);
  });
});

describe('a soft fog edge where the browser gives no other canvas', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    forgetBlurWay();
    for (const c of owned.splice(0)) c.destroy();
  });

  it('draws the fog whole with a hard edge, and soft again once it gives one', () => {
    const ops = { paint: rect('paint', 1, 0, 0, SIDE / 2, SIDE) };
    const [starved, later] = [compositor(12), compositor(12)];
    const real = HTMLCanvasElement.prototype.getContext;
    const none = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, ...asked: unknown[]) {
      return this.width === 32 && this.height === 32 ? null : Reflect.apply(real, this, asked) as null;
    } as typeof real);
    forgetBlurWay();
    starved.composite(ops);
    const fog = alphas(starved);
    expect(fog.reduce((sum, alpha) => sum + alpha, 0)).toBe((255 * SIDE * SIDE) / 2);
    none.mockRestore();
    later.composite(ops);
    expect(alphas(later).some((alpha) => alpha > 20 && alpha < 235)).toBe(true);
  });
});

describe('the fog tool with a soft edge', () => {
  const { scene } = fogScenes();

  it('shows the players the fade, and nothing of a map fogged whole', async () => {
    const s = await scene({ half: rect('half', 1, 0, 0, 64, 128) });
    s.showMapImage({ x: 0, y: 0, width: 128, height: 128 });
    s.fog.setEdge({ style: 'soft', width: 8 });
    expect(s.read(4, 64)).toBe(0);
    expect(s.read(124, 64)).toBe(255);
    const middle = s.read(64, 64);
    expect(middle).toBeGreaterThan(80);
    expect(middle).toBeLessThan(180);
    s.setFog({ whole: rect('whole', 2, 0, 0, 128, 128) });
    for (const [x, y] of [[0, 0], [127, 0], [0, 127], [127, 127], [64, 0], [0, 64]] as const) expect(s.read(x, y)).toBe(0);
  });
});
