import { afterAll, describe, expect, it } from 'vitest';
import { disposeImageProcessing, readArtSurface, renderVellumImage } from '../../src/app/imageProcessing/imageProcessing';

/** A dark figure in the middle of a `side` square: on nothing (see-through), on white paper, or filling it all (a painting). */
async function figure(side: number, ground: 'none' | 'paper' | 'painting'): Promise<Blob> {
  const canvas = new OffscreenCanvas(side, side);
  const ctx = canvas.getContext('2d')!;
  if (ground === 'paper') { ctx.fillStyle = '#faf8f4'; ctx.fillRect(0, 0, side, side); }
  if (ground === 'painting') {
    const gradient = ctx.createLinearGradient(0, 0, side, side);
    gradient.addColorStop(0, '#3a5f8a');
    gradient.addColorStop(1, '#8a3a4f');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, side, side);
  }
  ctx.fillStyle = '#2a6a3a';
  ctx.beginPath();
  ctx.ellipse(side / 2, side / 2, side * 0.18, side * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  return canvas.convertToBlob({ type: ground === 'paper' ? 'image/jpeg' : 'image/png', quality: 0.95 });
}

async function pixelsOf(image: Blob): Promise<{ width: number; height: number; at: (x: number, y: number) => [number, number, number, number] }> {
  const bitmap = await createImageBitmap(image);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height, at: (x, y) => { const i = (Math.round(y * (height - 1)) * width + Math.round(x * (width - 1))) * 4; return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!]; } };
}

const lightness = ([r, g, b]: number[]): number => (r! + g! + b!) / 3;
const placement = { centerX: 0.5, centerY: 0.5, width: 1 };

describe('vellum painted in the image workers', () => {
  afterAll(disposeImageProcessing);

  it('is opaque, tinted toward the figure\'s hue, lighter behind the head, with a soft shadow that hugs the figure', async () => {
    const { image, clear } = await renderVellumImage(await figure(400, 'none'), { placement, aspect: 1, minSize: 64, maxSize: 1024, vellum: { kind: 'vellum', seed: 'Imp' } }, 0.92);
    const vellum = await pixelsOf(image);
    expect(vellum.width).toBe(400);
    expect(vellum.at(0.1, 0.1)[3]).toBe(255);
    const [r, g, b] = vellum.at(0.85, 0.2);
    // The green figure tints the vellum green.
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    // Under the figure's lower edge its shadow darkens the vellum; far from it, none.
    expect(lightness(vellum.at(0.5, 0.78))).toBeLessThan(lightness(vellum.at(0.85, 0.78)) - 10);
    expect(lightness(vellum.at(0.5, 0.1))).toBeGreaterThan(lightness(vellum.at(0.05, 0.95)));
    expect(clear).toBeGreaterThan(0.6);
  });

  it('casts no shadow for art that moves, and is as high as its frame', async () => {
    const { image } = await renderVellumImage(await figure(400, 'none'), { placement, aspect: 1.5, minSize: 64, maxSize: 1024, vellum: { kind: 'vellum', seed: 'Imp', shadow: false } }, 0.92);
    const vellum = await pixelsOf(image);
    expect(vellum.height / vellum.width).toBeCloseTo(1.5, 1);
    expect(Math.abs(lightness(vellum.at(0.5, 0.68)) - lightness(vellum.at(0.75, 0.68)))).toBeLessThan(10);
  });

  it('follows a colour of the GM\'s own and is never larger than the art across it', async () => {
    const { image } = await renderVellumImage(await figure(300, 'none'), { placement: { ...placement, width: 1.5 }, aspect: 1, minSize: 64, maxSize: 1024, vellum: { kind: 'vellum', seed: 'Imp', hue: 0.6 } }, 0.92);
    const vellum = await pixelsOf(image);
    expect(vellum.width).toBe(200);
    const [r, , b] = vellum.at(0.85, 0.2);
    expect(b).toBeGreaterThan(r);
  });

  it('reads see-through art, art on paper with a cut-out copy, and a painting that fills its frame', async () => {
    expect((await readArtSurface(await figure(400, 'none'), 512)).surface).toBe('see-through');
    expect((await readArtSurface(await figure(400, 'painting'), 512)).surface).toBe('opaque');
    const paper = await readArtSurface(await figure(400, 'paper'), 512);
    expect(paper.surface).toBe('paper');
    const cut = await pixelsOf(paper.copy);
    expect(cut.at(0.05, 0.05)[3]).toBe(0);
    expect(cut.at(0.5, 0.5)[3]).toBe(255);
  });
});
