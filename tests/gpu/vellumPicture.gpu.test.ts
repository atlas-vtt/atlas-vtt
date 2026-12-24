import { afterAll, describe, expect, it } from 'vitest';
import { disposeImageProcessing, readArtSurface, renderVellumImage } from '../../src/app/imageProcessing/imageProcessing';
import { clearInOpening } from '../../src/app/imageProcessing/openingClear';
import { vellumShowsBehind } from '../../src/app/ringPanel/vellum/vellumShows';
import { vellumFrame } from '../../src/app/ringPanel/vellum/vellumFrame';
import { IRON_RING_ID, shownBuiltInRing } from '../../src/app/tokenLooks/builtInRings';
import { resolveShownLook } from '../../src/app/tokenLooks/resolveLook';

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

  it('never cuts out a picture with nothing on it or all of one colour, and reads one with nothing on it as see-through', async () => {
    const blank = new OffscreenCanvas(200, 200);
    blank.getContext('2d');
    expect((await readArtSurface(await blank.convertToBlob({ type: 'image/png' }), 512)).surface).toBe('see-through');
    for (const side of [1, 200]) {
      const solid = new OffscreenCanvas(side, side);
      const ctx = solid.getContext('2d')!;
      ctx.fillStyle = '#faf8f4';
      ctx.fillRect(0, 0, side, side);
      const read = await readArtSurface(await solid.convertToBlob({ type: 'image/png' }), 512);
      expect(read.surface).toBe('opaque');
      expect((await pixelsOf(read.copy)).at(0.5, 0.5)[3]).toBe(255);
    }
  });

  it('answers for the panel as the save does: art clear only in corners the ring hides shows nothing, a figure shows its opening', async () => {
    const shown = resolveShownLook({ look: { ring: IRON_RING_ID, art: { picture: 'a.png', scale: 1, x: 0, y: 0 } } }, null, IRON_RING_ID, shownBuiltInRing);
    const corners = new OffscreenCanvas(400, 400);
    const ctx = corners.getContext('2d')!;
    ctx.fillStyle = '#3a5f8a';
    ctx.fillRect(0, 0, 400, 400);
    for (const [x, y] of [[0, 0], [350, 0], [0, 350], [350, 350]]) ctx.clearRect(x!, y!, 50, 50);
    for (const [art, shows] of [[await corners.convertToBlob({ type: 'image/png' }), false], [await figure(400, 'none'), true]] as const) {
      const { masks } = await readArtSurface(art, 512);
      const frame = vellumFrame(shown, masks.size)!;
      const { clear } = await renderVellumImage(art, { ...frame, minSize: 64, maxSize: 1024, vellum: { kind: 'vellum', seed: 'Imp' } }, 0.92);
      expect(Math.abs(clearInOpening(masks.alpha, masks.size, frame.placement, frame.aspect) - clear!)).toBeLessThan(0.02);
      expect(vellumShowsBehind(masks, shown, { auto: true, cut: false })).toBe(shows);
      expect(vellumShowsBehind(masks, shown, { auto: false, cut: false })).toBe(shows);
    }
  });
});
