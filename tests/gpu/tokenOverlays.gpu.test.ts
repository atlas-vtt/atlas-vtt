import { Container, Sprite } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { tokenLooks, tokenOverlays } from '../../src/app/api/extensionPoints';
import { LOOK_LABEL, LOOK_UNDER_LABEL, OVERLAYS_LABEL, TokenOverlays } from '../../src/app/pixi/token-renderer/TokenOverlays';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import type { GridSystem } from '../../src/app/pixi/GridSystem';
import { TOKEN_ART_DISC_LABEL } from '../../src/app/pixi/token-renderer/tokenArtwork';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';

type TokenData = TokenGroupContainer['tokenData'];

function tokenGroup(size: number, turned = 0, tokenData: Partial<TokenData> = {}): TokenGroupContainer {
  const group = Object.assign(new Container(), { tokenId: 't', tokenData: tokenData as TokenData, tokenSize: size, artPath: '', strokeWidth: 4 }) as TokenGroupContainer;
  group.addChild(new Sprite({ label: 'tokenSprite', rotation: turned, width: size, height: size }));
  return group;
}

function picture(width: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width;
  return canvas.toDataURL('image/png');
}

afterEach(() => {
  tokenOverlays.clear();
  tokenLooks.clear();
});

it('draws every overlay on every token, sized by its ring, turned with its art, and takes it off again', async () => {
  const groups: TokenGroupContainer[] = [];
  const overlays = new TokenOverlays(() => groups.forEach((group) => overlays.update(group)));
  const small = tokenGroup(70);
  const large = tokenGroup(210, 1.2);
  groups.push(small, large);
  const remove = tokenOverlays.add({ image: picture(256), span: 1.3 });
  overlays.update(small);
  overlays.update(large);
  const layer = (group: Container): Container | null => group.getChildByLabel(OVERLAYS_LABEL);
  await vi.waitFor(() => expect(layer(small)?.children).toHaveLength(1));

  // Ring of a 70 px token: 70 + 2 × 4 px of stroke.
  expect(layer(small)!.width).toBeCloseTo(78 * 1.3);
  expect(layer(large)!.width).toBeCloseTo(218 * 1.3);
  // A token placed turned wears it turned; turning the token turns it with the ring.
  expect(layer(large)!.rotation).toBeCloseTo(1.2);
  new SpriteFactory({} as GridSystem).updateTokenRotation(small, 90);
  expect(layer(small)!.rotation).toBeCloseTo(Math.PI / 2);

  // An update with the same overlays keeps the layer it has.
  const kept = layer(small);
  overlays.update(small);
  expect(layer(small)).toBe(kept);

  remove();
  overlays.update(small);
  expect(layer(small)).toBeNull();
});

it('draws on each token what a plugin answers for it: over the ring or under the art, by the ring or the art, in the ring colour', async () => {
  const groups: TokenGroupContainer[] = [];
  const overlays = new TokenOverlays(() => groups.forEach((group) => overlays.update(group)));
  const framed = tokenGroup(70, 0.5, { id: 'framed', ringColor: '#ff0000' });
  const plain = tokenGroup(70, 0, { id: 'plain' });
  const ring = new Sprite({ label: 'tokenRing', width: 78, height: 78 });
  framed.addChild(ring);
  groups.push(framed, plain);
  const frame = picture(64);
  const backdrop = picture(32);
  const asked: unknown[] = [];
  let hideRing = true;
  const stop = tokenLooks.add((token) => {
    asked.push(token);
    if (token.id !== 'framed') return null;
    return {
      hideRing,
      layers: [
        { image: frame, span: 1.2, tint: true },
        { image: backdrop, span: 1, of: 'art', under: true },
        { image: '', span: 1 },
      ],
    };
  });
  groups.forEach((group) => overlays.update(group));
  const over = (group: Container): Container | null => group.getChildByLabel(LOOK_LABEL);
  const under = (group: Container): Container | null => group.getChildByLabel(LOOK_UNDER_LABEL);
  await vi.waitFor(() => expect(over(framed)?.children).toHaveLength(1));
  await vi.waitFor(() => expect(under(framed)?.children).toHaveLength(1));

  // The plugin was handed a frozen copy, and asked once per token until its answers change.
  expect(Object.isFrozen(asked[0])).toBe(true);
  expect(asked).toHaveLength(2);
  // Only the token the plugin answered for wears anything.
  expect(over(plain)).toBeNull();
  expect(under(plain)).toBeNull();
  // Over the ring: 1.2 ring diameters wide, in the ring's colour, turned with the art.
  expect(over(framed)!.width).toBeCloseTo(78 * 1.2);
  expect(over(framed)!.rotation).toBeCloseTo(0.5);
  expect((over(framed)!.children[0] as Sprite).tint).toBe(0xff0000);
  // Under the art, as wide as the art's disc, below it in the order.
  expect(under(framed)!.width).toBeCloseTo(70);
  framed.sortChildren();
  expect(framed.getChildIndex(under(framed)!)).toBeLessThan(framed.getChildIndex(framed.getChildByLabel('tokenSprite')!));
  expect(framed.getChildIndex(over(framed)!)).toBeGreaterThan(framed.getChildIndex(ring));
  // The plugin draws the ring itself: Atlas' is left out, and comes back when the plugin says so.
  expect(ring.visible).toBe(false);
  hideRing = false;
  tokenLooks.changed();
  overlays.update(framed);
  expect(ring.visible).toBe(true);

  // A token seen from the level above wears the same look.
  const below = new Container();
  const art = new Sprite({ width: 70, height: 70, rotation: 0.25 });
  below.addChild(art);
  overlays.drawLook(below, { id: 'framed', ringColor: '#00ff00' } as TokenData, art, 78);
  expect(over(below)!.width).toBeCloseTo(78 * 1.2);
  expect(over(below)!.rotation).toBeCloseTo(0.25);
  expect((over(below)!.children[0] as Sprite).tint).toBe(0x00ff00);

  stop();
  overlays.update(framed);
  expect(over(framed)).toBeNull();
  expect(under(framed)).toBeNull();
});

it('draws nothing for a plugin that throws or answers nonsense, and still asks the others', () => {
  const overlays = new TokenOverlays(() => undefined);
  const group = tokenGroup(70, 0, { id: 'a' });
  const ring = new Sprite({ label: 'tokenRing', width: 78, height: 78 });
  group.addChild(ring);
  tokenLooks.add(() => { throw new Error('broken plugin'); });
  tokenLooks.add(() => 'nonsense' as never);
  tokenLooks.add(() => ({ layers: 'none' as never, hideRing: true }));
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  overlays.update(group);
  expect(errors).toHaveBeenCalledTimes(1);
  errors.mockRestore();
  expect(group.getChildByLabel(LOOK_LABEL)).toBeNull();
  expect(ring.visible).toBe(false);
});

it('fits framed art to the share of the ring a plugin names, and to Atlas\' own disc again without it', () => {
  const overlays = new TokenOverlays(() => undefined);
  const group = tokenGroup(70, 0, { id: 'a' });
  let artShare: number | undefined = 0.5;
  tokenLooks.add(() => ({ layers: [], artShare }));
  overlays.update(group);
  const art = group.getChildByLabel('tokenSprite')!;
  // Half of the ring of a 70 px token: 70 + 2 × 4 px of stroke.
  expect(art.width).toBeCloseTo(39);
  expect(group.getChildByLabel(TOKEN_ART_DISC_LABEL)!.width).toBeCloseTo(39, 0);
  // A share out of range is brought into it.
  artShare = 0.01;
  tokenLooks.changed();
  overlays.update(group);
  expect(art.width).toBeCloseTo(78 * 0.3);
  artShare = undefined;
  tokenLooks.changed();
  overlays.update(group);
  expect(art.width).toBeCloseTo(70);
  // Unframed art is whole and takes no share.
  const unframed = tokenGroup(70, 0, { id: 'b', showRing: false });
  artShare = 0.5;
  tokenLooks.changed();
  overlays.update(unframed);
  expect(unframed.getChildByLabel('tokenSprite')!.width).toBeCloseTo(78);
});
