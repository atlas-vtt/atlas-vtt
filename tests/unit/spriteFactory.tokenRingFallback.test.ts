import { expect, it } from 'vitest';
import { Container, Graphics } from 'pixi.js';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';

const factory = (): SpriteFactory => new SpriteFactory({ getOptions: () => ({ size: 70, type: 'square' }) } as never);

it('draws a plain ring in the ring\'s place while no ring picture has loaded', () => {
  const container = Object.assign(new Container(), { tokenSize: 70, tokenData: {} });
  const ring = factory().createTokenRing(container as never, '#ffffff', 70);
  expect(ring).toBeInstanceOf(Graphics);
  expect(ring?.label).toBe('tokenRing');
  expect(container.getChildByLabel('tokenRing', true)).toBe(ring);
});

it('never adds a ring to a token whose ring is disabled', () => {
  const container = Object.assign(new Container(), { tokenSize: 70, tokenData: { showRing: false } });
  expect(factory().createTokenRing(container as never, '#ffffff', 70)).toBeNull();
  expect(container.getChildByLabel('tokenRing', true)).toBeNull();
});

it('turns the ring with the art, also a ring drawn anew on a turned token', () => {
  const made = factory();
  const art = Object.assign(new Container(), { label: 'tokenSprite' });
  const container = Object.assign(new Container(), { tokenSize: 70, tokenData: {} });
  container.addChild(art);
  made.createTokenRing(container as never, '#ffffff', 70);
  made.updateTokenRotation(container, 90);
  expect(container.getChildByLabel('tokenRing', true)?.rotation).toBeCloseTo(Math.PI / 2);
  expect(made.createTokenRing(container as never, '#ff0000', 70)?.rotation).toBeCloseTo(Math.PI / 2);
});
