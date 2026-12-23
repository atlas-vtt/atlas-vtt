import { describe, expect, it } from 'vitest';
import { Texture, type Container } from 'pixi.js';
import { BelowTokens } from '../../../src/app/pixi/lighting/levels/BelowTokens';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { getTokenRingOuterDiameter } from '../../../src/app/pixi/token-renderer/tokenRingMetrics';
import type { TokenEntity } from '../../../src/app/types';

const art = { hold: () => ({ texture: Promise.resolve(Texture.WHITE), seen: true, setSeen: (): void => {}, onReplaced: (): void => {}, release: (): void => {} }) };

function token(changes: Partial<TokenEntity>): TokenEntity {
  return { id: 't', x: 100, y: 100, size: 1, imagePath: 'goblin.png', ...changes } as TokenEntity;
}

/** The ring as drawn: its picture where it loaded, a plain ring in its place here, where no picture loads. */
function ringOf(tokens: BelowTokens): (Container & { tint: number }) | null {
  return tokens.view.children[0]?.getChildByLabel('tokenRing', true) ?? null;
}

describe('Tokens of a level below', () => {
  it('wear their ring in its colour, at the size the map draws it', () => {
    const tokens = new BelowTokens(art, () => {});
    tokens.sync({ t: token({ ringColor: '#ff0000' }) }, 70, 1.2);

    const ring = ringOf(tokens);
    expect(ring?.visible).toBe(true);
    expect(ring?.tint).toBe(0xff0000);
    expect(ring?.width).toBeCloseTo(getTokenRingOuterDiameter(computeTokenPixelSize(70, 1) * 1.2, computeTokenStrokeWidth(70), 1.2));
  });

  it('wear a white ring without a colour, and none where the token shows none', () => {
    const tokens = new BelowTokens(art, () => {});
    tokens.sync({ t: token({}) }, 70, 1);
    expect(ringOf(tokens)?.tint).toBe(0xffffff);

    tokens.sync({ t: token({ showRing: false }) }, 70, 1);
    expect(ringOf(tokens)).toBeNull();
  });
});
