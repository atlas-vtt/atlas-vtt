import { describe, expect, it } from 'vitest';
import { beamInner, beamOf, directionTo, innerShare, snapDirection, withBeam, withInner } from '../lightBeam';
import { fadeOf } from '../lightingConstants';
import { LIGHT_PRESETS } from '../lightPresets';

const TORCH = LIGHT_PRESETS.torch.emission;

describe('a light\'s beam', () => {
  it('stores the angle it shines, and none for a light that shines all around', () => {
    expect(withBeam(TORCH, 60).angle).toBe(60);
    expect(withBeam({ ...TORCH, angle: 60 }, 360)).toEqual(TORCH);
    expect('angle' in withBeam({ ...TORCH, angle: 60 }, 360)).toBe(false);
    expect(withBeam(TORCH, 360)).toBe(TORCH);
    const lantern = { ...TORCH, angle: 60 };
    expect(withBeam(lantern, 60)).toBe(lantern);
  });

  it('faces up at rotation 0 and turns clockwise, as a token does', () => {
    expect(beamOf({ emission: { ...TORCH, angle: 90 } })).toEqual({ facing: -Math.PI / 2, angle: Math.PI / 2 });
    expect(beamOf({ rotation: 90, emission: { ...TORCH, angle: 90 } })!.facing).toBeCloseTo(0);
    expect(beamOf({ rotation: 90, emission: { ...TORCH, angle: 90 } }, 35)!.apex).toBe(35);
  });

  it('has no beam when it shines all around, and never as a source of darkness', () => {
    expect(beamOf({ rotation: 90, emission: TORCH })).toBeUndefined();
    expect(beamOf({ rotation: 90, emission: { ...TORCH, angle: 90, darkness: true } })).toBeUndefined();
  });

  it('reads an inner angle from 0 up to below the beam, and none for a light without a beam or one bright to its sides', () => {
    expect(beamInner({ ...TORCH, angle: 60, innerAngle: 20 })).toBe(20);
    expect(beamInner({ ...TORCH, angle: 60, innerAngle: 0 })).toBe(0);
    expect(beamInner({ ...TORCH, angle: 60, innerAngle: -10 })).toBe(0);
    for (const innerAngle of [60, 90, undefined, 'wide', Number.NaN, Infinity]) expect(beamInner({ ...TORCH, angle: 60, innerAngle })).toBeUndefined();
    expect(beamInner({ ...TORCH, innerAngle: 20 })).toBeUndefined();
    expect(beamInner({ ...TORCH, angle: 360, innerAngle: 20 })).toBeUndefined();
    // The beam that grew narrower than its inner angle is bright to its sides.
    expect(beamInner({ ...TORCH, angle: 15, innerAngle: 20 })).toBeUndefined();
  });

  it('stores an inner angle below the beam, and none as wide as the beam', () => {
    const lantern = { ...TORCH, angle: 60 };
    expect(withInner(lantern, 25).innerAngle).toBe(25);
    expect(withInner(lantern, 0).innerAngle).toBe(0);
    expect('innerAngle' in withInner({ ...lantern, innerAngle: 25 }, 60)).toBe(false);
    expect(withInner(lantern, 60)).toBe(lantern);
    const cored = { ...lantern, innerAngle: 25 };
    expect(withInner(cored, 25)).toBe(cored);
    expect(withInner(TORCH, 25)).toBe(TORCH);
  });

  it('leaves the whole beam where the inner angle is the beam\'s own, and fades from the axis where it is 0', () => {
    const half = Math.PI / 6;
    for (const offAxis of [0, 0.1, 0.3, 0.5, half]) expect(innerShare(offAxis, half, half)).toBe(1);
    expect(innerShare(0, half, 0)).toBe(1);
    expect(innerShare(half, half, 0)).toBe(0);
    const shares = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((offAxis) => innerShare(offAxis, half, 0));
    for (let i = 1; i < shares.length; i++) expect(shares[i]!).toBeLessThan(shares[i - 1]!);
    expect(innerShare(half / 2, half, 0)).toBeCloseTo(fadeOf(0.5));
  });

  it('keeps full brightness within the inner angle and fades only between it and the side', () => {
    const half = Math.PI / 4;
    const inner = Math.PI / 8;
    for (const offAxis of [0, inner / 2, inner]) expect(innerShare(offAxis, half, inner)).toBe(1);
    expect(innerShare((inner + half) / 2, half, inner)).toBeGreaterThan(0);
    expect(innerShare((inner + half) / 2, half, inner)).toBeLessThan(1);
    expect(innerShare(half, half, inner)).toBe(0);
    expect(innerShare(half + 0.1, half, inner)).toBe(0);
  });

  it('reads the direction from the light to a point as a rotation', () => {
    const light = { x: 100, y: 100 };
    expect(directionTo(light, { x: 100, y: 0 })).toBeCloseTo(0);
    expect(directionTo(light, { x: 200, y: 100 })).toBeCloseTo(90);
    expect(directionTo(light, { x: 100, y: 200 })).toBeCloseTo(180);
    expect(directionTo(light, { x: 0, y: 100 })).toBeCloseTo(270);
  });

  it('snaps a direction to five degrees, to whole degrees with Alt, within one turn', () => {
    expect(snapDirection(93.4, false)).toBe(95);
    expect(snapDirection(93.4, true)).toBe(93);
    expect(snapDirection(-10, false)).toBe(350);
    expect(snapDirection(358, false)).toBe(0);
    expect(snapDirection(725, false)).toBe(5);
  });
});
