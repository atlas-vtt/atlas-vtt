import { describe, expect, it } from 'vitest';
import { emissionChange, withEmissionChange } from '../../src/app/lighting/lightEmissionChange';
import type { LightEmission } from '../../src/app/types/lightingTypes';

const TORCH: LightEmission = { bright: 20, dim: 40, color: '#ff9a3c', intensity: 1, animation: 'torch', kind: 'torch' };
const LANTERN: LightEmission = { bright: 30, dim: 60, color: '#ffd28a', intensity: 0.8, animation: 'none', kind: 'lantern', angle: 90 };

describe('a change of a light\'s emission', () => {
  it('holds the fields the control set, also where the other light already has them, and a field taken away as undefined', () => {
    expect(emissionChange(LANTERN, { ...TORCH, color: '#0000ff' }, ['color'])).toEqual({ color: '#0000ff' });
    expect(emissionChange(TORCH, TORCH, ['intensity'])).toEqual({ intensity: 1 });
    const { angle: _gone, ...round } = LANTERN;
    const change = emissionChange(LANTERN, round, ['angle']);
    expect(Object.keys(change)).toEqual(['angle']);
    expect(change.angle).toBeUndefined();
  });

  it('holds the whole emission for a preset, taking away what the other light has beyond it', () => {
    expect(withEmissionChange(LANTERN, emissionChange(LANTERN, TORCH, 'whole'))).toEqual(TORCH);
    expect(withEmissionChange({ ...TORCH, intensity: 0.9 }, emissionChange({ ...TORCH, intensity: 0.9 }, TORCH, 'whole'))).toEqual(TORCH);
  });

  it('leaves the range a typed or dragged range pushed along to each light', () => {
    expect(withEmissionChange(LANTERN, emissionChange(LANTERN, { ...TORCH, bright: 50, dim: 50 }, ['bright']))).toMatchObject({ bright: 50, dim: 60 });
  });

  it('is made on another light, which keeps every field the change does not name', () => {
    expect(withEmissionChange(LANTERN, { color: '#0000ff' })).toEqual({ ...LANTERN, color: '#0000ff' });
    expect(withEmissionChange(LANTERN, { angle: undefined })).not.toHaveProperty('angle');
    expect(LANTERN.angle).toBe(90);
  });

  it('keeps dim at least as far as bright, taking along the range the change did not name', () => {
    expect(withEmissionChange(TORCH, { bright: 50 })).toMatchObject({ bright: 50, dim: 50 });
    expect(withEmissionChange(LANTERN, { dim: 10 })).toMatchObject({ bright: 10, dim: 10 });
    expect(withEmissionChange(TORCH, { bright: 50, dim: 45 })).toMatchObject({ bright: 50, dim: 45 });
  });

  it('gives a light glowing from an area no beam or flame', () => {
    expect(withEmissionChange(TORCH, { angle: 60, sourceRadius: 2, color: '#0000ff' }, true)).toEqual({ ...TORCH, color: '#0000ff' });
  });
});
