import { describe, expect, it } from 'vitest';
import { bandAbove, crossing } from '../../../src/app/pixi/token-renderer/hud/aboveHead';

describe('a name and bars over their token\'s head', () => {
  it('stand a few screen pixels over the ring, and over the badges where the token has any', () => {
    expect(bandAbove(35, 0, 16, 1)).toEqual({ minY: -54, maxY: -38 });
    expect(bandAbove(35, 0, 16, 2).maxY).toBe(-41);
    expect(bandAbove(35, 1, 16, 1).maxY).toBeLessThan(-39);
  });

  it('go out under the token before they come up over it, so they never cross the art', () => {
    const steps = Array.from({ length: 21 }, (_, i) => crossing(i / 20));
    expect(steps[0]).toEqual({ over: false, alpha: 1 });
    expect(steps[20]).toEqual({ over: true, alpha: 1 });
    // Where they change sides nothing of them shows
    expect(steps[10]!.alpha).toBe(0);
    expect(steps[9]!.over || !steps[11]!.over).toBe(false);
  });
});
