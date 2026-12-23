import { describe, expect, it } from 'vitest';
import { layOutLook, type LaidPart, type LookLayout } from '../../../src/app/tokenLooks/lookLayout';
import { BUILT_IN_RING_IDS, shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import { resolveShownLook } from '../../../src/app/tokenLooks/resolveLook';
import type { ShownLook, ShownRing } from '../../../src/app/tokenLooks/shownLook';
import { getTokenRingOuterDiameter, tokenArtBox } from '../../../src/app/pixi/token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';

/** Footprints of tokens on grids as Atlas sizes them: small, medium and huge tokens on small, usual and large cells. */
const FOOTPRINTS = [35, 70, 140].flatMap((cell) => [0.875, 1, 2].map((size) => ({
  cell, size, diameter: computeTokenPixelSize(cell, size), inset: computeTokenStrokeWidth(cell),
})));
const ARTS = [{ width: 400, height: 400 }, { width: 300, height: 512 }, { width: 1024, height: 256 }];

const lookOf = (fields: object): ShownLook => resolveShownLook(fields, null, 'atlas:iron', shownBuiltInRing);
const partOf = <P extends LaidPart['part']>(layout: LookLayout, part: P): Extract<LaidPart, { part: P }> | undefined =>
  layout.parts.find((laid): laid is Extract<LaidPart, { part: P }> => laid.part === part);
const sizeOf = (laid: LaidPart | undefined) => laid && { width: laid.box.width, height: laid.box.height, cx: laid.box.x + laid.box.width / 2, cy: laid.box.y + laid.box.height / 2 };

describe('a token laid out', () => {
  it.each(BUILT_IN_RING_IDS)('with the built-in ring %s lies exactly where Atlas draws it today', (ring) => {
    for (const { diameter, inset } of FOOTPRINTS) {
      for (const art of ARTS) {
        const layout = layOutLook(lookOf({ look: { ring } }), { diameter, inset }, art);
        const today = tokenArtBox(diameter, inset, true, art.width, art.height);
        const ringSide = getTokenRingOuterDiameter(diameter, inset);
        expect(layout.parts.map(({ part }) => part)).toEqual(['art', 'ring']);
        expect(sizeOf(partOf(layout, 'art'))).toEqual({ width: today.width, height: today.height, cx: 0, cy: 0 });
        expect(partOf(layout, 'art')?.clip).toEqual({ radius: diameter / 2 });
        expect(sizeOf(partOf(layout, 'ring'))).toEqual({ width: ringSide, height: ringSide, cx: 0, cy: 0 });
      }
    }
  });

  it('without a ring keeps its art whole and its proportions, exactly as Atlas draws it today', () => {
    for (const { diameter, inset } of FOOTPRINTS) {
      for (const art of ARTS) {
        const layout = layOutLook(lookOf({ showRing: false }), { diameter, inset }, art);
        const today = tokenArtBox(diameter, inset, false, art.width, art.height);
        expect(layout.parts.map(({ part }) => part)).toEqual(['art']);
        expect(sizeOf(partOf(layout, 'art'))).toEqual({ width: today.width, height: today.height, cx: 0, cy: 0 });
        expect(partOf(layout, 'art')?.clip).toBeNull();
        expect(layout.bounds).toEqual(partOf(layout, 'art')?.box);
      }
    }
  });

  it('draws a wide ring and its effects past the footprint, in order, while framed art stays in its disc', () => {
    const footprint = { diameter: 62, inset: 4 };
    const look = lookOf({
      look: {
        ring: 'atlas:oak', background: { colour: '#000000' }, over: 'top',
        art: { picture: 'whole.webp', scale: 1.5, x: 0, y: -0.1 },
        effects: [{ picture: 'f.webp', span: 3, at: 'front' }, { picture: 'b.webp', span: 2, at: 'behind' }],
      },
    });
    const layout = layOutLook({ ...look, ring: { ...look.ring!, span: 1.6 } }, footprint, { width: 1, height: 1 });
    expect(layout.parts.map(({ part }) => part)).toEqual(['effect', 'background', 'art', 'ring', 'over', 'effect']);
    expect(sizeOf(partOf(layout, 'ring'))).toEqual({ width: 112, height: 112, cx: 0, cy: 0 });
    expect(sizeOf(partOf(layout, 'art'))).toEqual({ width: 105, height: 105, cx: 0, cy: -7 });
    expect(partOf(layout, 'over')?.box).toEqual(partOf(layout, 'art')?.box);
    expect(sizeOf(partOf(layout, 'background'))).toMatchObject({ width: 62, height: 62 });
    expect(layout.bounds).toEqual({ x: -105, y: -105, width: 210, height: 210 });
    expect(layout.tokenDiameter).toBe(70);
  });

  describe('with a ring of the vault', () => {
    const footprint = { diameter: 62, inset: 4 };
    const wings: ShownRing = {
      id: 'ring_wings', builtIn: false, picture: { kind: 'vault', path: 'wings.webp' }, animation: null,
      opening: { x: 0.1, y: -0.2, radius: 0.5 }, aspect: 1.25, shape: null, span: 1.6, recolours: true, background: null,
    };
    const wearing = (ring: ShownRing, look: object = {}): ShownLook => resolveShownLook({ look: { ring: ring.id, ...look } }, null, null, () => ring);

    it('puts its opening on the token, keeps its proportions, and lets the art reach just under the band', () => {
      const layout = layOutLook(wearing(wings), footprint, { width: 400, height: 400 });
      const ring = partOf(layout, 'ring')!.box;
      expect({ width: ring.width, height: ring.height }).toEqual({ width: 112, height: 140 });
      // The opening's centre in the picture, from the picture's own centre, comes to lie on the token's.
      expect(ring.x + ring.width / 2 + 0.1 * 56).toBeCloseTo(0);
      expect(ring.y + ring.height / 2 - 0.2 * 56).toBeCloseTo(0);
      const clip = partOf(layout, 'art')!.clip as { radius: number };
      expect(clip.radius).toBeGreaterThan(28);
      expect(clip.radius).toBeLessThan(30);
      expect(sizeOf(partOf(layout, 'art'))!.width).toBeCloseTo(clip.radius * 2);
    });

    it('cuts art and background by the shape of an opening that is no circle', () => {
      const shield = { ...wings, shape: { kind: 'vault', path: 'shape.webp' } as const };
      const layout = layOutLook(wearing(shield, { background: { colour: '#123456' } }), footprint, { width: 1, height: 1 });
      const ring = partOf(layout, 'ring')!.box;
      expect(partOf(layout, 'art')!.clip).toEqual({ box: ring });
      expect(partOf(layout, 'background')).toEqual({ part: 'background', box: ring, clip: { box: ring } });
    });

    it('keeps a whole picture in proportion and as large with a ring as without one', () => {
      const art = { picture: 'dragon.webp', scale: 2, x: 0, y: 0 };
      const tall = { width: 300, height: 600 };
      const framed = partOf(layOutLook(wearing(wings, { art }), footprint, tall), 'art')!.box;
      const bare = partOf(layOutLook(lookOf({ look: { ring: null, art } }), footprint, tall), 'art')!.box;
      expect({ width: framed.width, height: framed.height }).toEqual({ width: 70, height: 140 });
      expect(bare).toEqual(framed);
    });
  });
});
