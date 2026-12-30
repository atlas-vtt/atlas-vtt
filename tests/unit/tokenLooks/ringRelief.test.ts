// @vitest-environment jsdom
import { Texture, TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { PictureHold } from '../../../src/app/pixi/token-renderer/look/lookPictures';
import { ringReliefOf } from '../../../src/app/pixi/token-renderer/look/depth/ringRelief';
import { ownRing } from '../../helpers/lookFixtures';

/** A picture whose pixels nobody can read here: its form comes out as none, in its turn like any other. */
const pictureOf = (): { hold: PictureHold; source: TextureSource } => {
  const source = new TextureSource({ width: 8, height: 8 });
  return { hold: { texture: new Texture({ source }), failed: false, settled: Promise.resolve(), dyed: () => null, release: () => undefined }, source };
};
const ask = (hold: PictureHold, arrived: () => void, radius = 0.7): unknown => ringReliefOf(ownRing('own.png', { opening: { x: 0, y: 0, radius } }), hold, () => null, arrived);

describe('the form of a ring that brings none', () => {
  it('comes later, once for all who wait, and is there at once from then on', async () => {
    const { hold } = pictureOf();
    const [one, two] = [vi.fn(), vi.fn()];
    expect([ask(hold, one), ask(hold, one), ask(hold, two, 0.71)]).toEqual([undefined, undefined, undefined]);
    await vi.waitFor(() => expect(two).toHaveBeenCalledTimes(1));
    expect(one).toHaveBeenCalledTimes(1);
    expect(ask(hold, one)).toBeNull();
  });

  it('comes to everybody else where one token cannot be drawn', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const [first, second] = [pictureOf(), pictureOf()];
    const [beside, after] = [vi.fn(), vi.fn()];
    ask(first.hold, () => { throw new Error('broken'); });
    ask(first.hold, beside);
    ask(second.hold, after);
    await vi.waitFor(() => expect(after).toHaveBeenCalledTimes(1));
    expect(beside).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });

  it('is asked of no picture that went meanwhile, and the next still comes', async () => {
    const [gone, next] = [pictureOf(), pictureOf()];
    const [never, after] = [vi.fn(), vi.fn()];
    ask(gone.hold, never);
    ask(next.hold, after);
    gone.source.destroy();
    await vi.waitFor(() => expect(after).toHaveBeenCalledTimes(1));
    expect(never).not.toHaveBeenCalled();
  });
});
