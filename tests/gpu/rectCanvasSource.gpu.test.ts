import '../setup/obsidianDom';
import { Container, RenderTexture, Sprite, Texture, type WebGLRenderer } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDomHost } from '../../src/app/host/dom';
import { createTestRenderer, readRgba } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { resetContext } from '../../src/app/pixi/lighting/__tests__/rendererHarness';
import { RectCanvasSource } from '../../src/app/pixi/utils/RectCanvasSource';
import { meterTextures } from '../helpers/fogMemoryMeter';

/** A canvas texture takes only the part of its canvas that changed, and its whole canvas wherever it holds nothing of it. */

const SIZE = 64;
const PART = { x: 16, y: 8, width: 24, height: 12 };
let renderer: WebGLRenderer;
beforeEach(async () => { renderer = await createTestRenderer(SIZE); });
afterEach(() => renderer.destroy());

function paint(canvas: HTMLCanvasElement, color: string): void {
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
}

/** What `texture` shows over a target of its size: each pixel's red and blue, row by row. */
function shown(texture: Texture): Array<'red' | 'blue' | 'other'> {
  const view = new Container();
  view.addChild(new Sprite({ texture, width: SIZE, height: SIZE }));
  const target = RenderTexture.create({ width: SIZE, height: SIZE });
  renderer.render({ container: view, target, clear: true });
  const pixels = readRgba(renderer, target);
  target.destroy(true);
  view.destroy();
  return Array.from({ length: SIZE * SIZE }, (_, i) => {
    const [r, b] = [pixels[i * 4]!, pixels[i * 4 + 2]!];
    if (r > 250 && b < 5) return 'red';
    if (b > 250 && r < 5) return 'blue';
    return 'other';
  });
}

const inPart = (i: number): boolean => {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  return x >= PART.x && x < PART.x + PART.width && y >= PART.y && y < PART.y + PART.height;
};

function canvasTexture(): { canvas: HTMLCanvasElement; texture: Texture<RectCanvasSource> } {
  const canvas = getDomHost().createCanvas(undefined, { width: SIZE, height: SIZE });
  paint(canvas, '#ff0000');
  return { canvas, texture: new Texture<RectCanvasSource>({ source: new RectCanvasSource(canvas) }) };
}

describe('a texture of a canvas that takes a part of it', () => {
  it('takes that part alone, and keeps the rest as it was', () => {
    const { canvas, texture } = canvasTexture();
    expect(shown(texture).every((color) => color === 'red')).toBe(true);
    const meter = meterTextures(renderer.gl);
    paint(canvas, '#0000ff');
    texture.source.updateRect(PART);
    const after = shown(texture);
    meter.stop();
    expect(after.filter((_, i) => inPart(i)).every((color) => color === 'blue')).toBe(true);
    expect(after.filter((_, i) => !inPart(i)).every((color) => color === 'red')).toBe(true);
    expect(meter.uploaded()).toBe(PART.width * PART.height * 4);
    texture.destroy(true);
  });

  it('takes the whole canvas where the GPU holds none of it yet', () => {
    const { canvas, texture } = canvasTexture();
    paint(canvas, '#0000ff');
    texture.source.updateRect(PART);
    expect(shown(texture).every((color) => color === 'blue')).toBe(true);
    texture.destroy(true);
  });

  it('leaves every other upload reading its source from the start', () => {
    const { canvas, texture } = canvasTexture();
    shown(texture);
    paint(canvas, '#0000ff');
    texture.source.updateRect(PART);
    const other = getDomHost().createCanvas(undefined, { width: SIZE, height: SIZE });
    paint(other, '#0000ff');
    const plain = Texture.from(other);
    expect(shown(plain).every((color) => color === 'blue')).toBe(true);
    plain.destroy(true);
    texture.destroy(true);
  });

  it('comes back whole from its canvas after the context was lost and restored', async () => {
    const { canvas, texture } = canvasTexture();
    shown(texture);
    paint(canvas, '#0000ff');
    texture.source.updateRect(PART);
    await resetContext(renderer);
    expect(shown(texture).every((color) => color === 'blue')).toBe(true);
    texture.destroy(true);
  });
});
