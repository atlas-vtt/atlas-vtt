import { describe, expect, it } from 'vitest';
import { clearInOpening, type AlphaMask } from '../../../src/app/imageProcessing/openingClear';
import { vellumShowsBehind } from '../../../src/app/ringPanel/vellum/vellumShows';
import { IRON_RING_ID, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookArt } from '../../../src/app/tokenLooks/lookTypes';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import type { ShownLook } from '../../../src/app/tokenLooks/shownLook';

const SIDE = 128;
const maskOf = (alphaAt: (u: number, v: number) => number): AlphaMask => ({
  width: SIDE, height: SIDE, alpha: Uint8Array.from({ length: SIDE * SIDE }, (_, index) => alphaAt(((index % SIDE) + 0.5) / SIDE, (Math.floor(index / SIDE) + 0.5) / SIDE)),
});
const fromMiddle = (u: number, v: number): number => Math.hypot(u - 0.5, v - 0.5);
const size = { width: 400, height: 400 };
const masks = (alpha: AlphaMask, cut: AlphaMask | null = null) => ({ size, alpha, cut });
const ringed = (art?: Partial<LookArt>): ShownLook => resolveShownLook({ look: { ring: IRON_RING_ID, art: { picture: 'a.webp', scale: 1, x: 0, y: 0, ...art } } }, null, IRON_RING_ID, shownBuiltInRing);
const AUTO = { auto: true, cut: false };
const CHOSEN = { auto: false, cut: false };

describe('whether art shows anything behind it inside its opening', () => {
  it('counts what the opening shows, never corners a ring hides', () => {
    // A painting whose corners are clear, outside the disc of its square.
    const corners = maskOf((u, v) => (fromMiddle(u, v) > 0.5 ? 0 : 255));
    expect(clearInOpening(corners, size, { centerX: 0.5, centerY: 0.5, width: 1 }, 1)).toBeLessThan(0.01);
    expect(vellumShowsBehind(masks(corners), ringed(), AUTO)).toBe(false);
    expect(vellumShowsBehind(masks(corners), ringed(), CHOSEN)).toBe(false);
  });

  it('needs a twentieth of the opening for vellum by itself, anything visible for one chosen', () => {
    // A painting with a soft rim: about 3 % of the opening clear.
    const rim = maskOf((u, v) => (fromMiddle(u, v) > 0.443 ? 0 : 255));
    expect(vellumShowsBehind(masks(rim), ringed(), AUTO)).toBe(false);
    expect(vellumShowsBehind(masks(rim), ringed(), CHOSEN)).toBe(true);
    const figure = maskOf((u, v) => (Math.hypot((u - 0.5) / 0.2, (v - 0.5) / 0.3) <= 1 ? 255 : 0));
    expect(vellumShowsBehind(masks(figure), ringed(), AUTO)).toBe(true);
  });

  it('follows the art where it lies: a painting zoomed out shows the opening around it, one zoomed in a figure covers all', () => {
    const painting = maskOf(() => 255);
    expect(vellumShowsBehind(masks(painting), ringed(), AUTO)).toBe(false);
    expect(vellumShowsBehind(masks(painting), ringed({ scale: 0.6 }), AUTO)).toBe(true);
    const figure = maskOf((u, v) => (fromMiddle(u, v) <= 0.2 ? 255 : 0));
    expect(vellumShowsBehind(masks(figure), ringed({ scale: 3 }), AUTO)).toBe(false);
    expect(vellumShowsBehind(masks(figure), ringed({ scale: 3, x: 0.5 }), AUTO)).toBe(true);
  });

  it('counts art with nothing on it as all clear, and art on paper as cut out only where asked', () => {
    expect(vellumShowsBehind(masks(maskOf(() => 0)), ringed(), AUTO)).toBe(true);
    const onPaper = masks(maskOf(() => 255), maskOf((u, v) => (fromMiddle(u, v) <= 0.25 ? 255 : 0)));
    expect(vellumShowsBehind(onPaper, ringed(), AUTO)).toBe(false);
    expect(vellumShowsBehind(onPaper, ringed(), { auto: false, cut: true })).toBe(true);
  });
});
