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

  it('change ring and art together: neither is drawn with the other\'s before the next art is here', async () => {
    const pictures = new Map([['goblin.png', new Texture()], ['bear.png', new Texture()]]);
    let arrive: () => void = () => undefined;
    const waits = new Promise<void>((resolve) => { arrive = resolve; });
    const slow = { hold: (path: string) => ({ ...art.hold(), texture: path === 'bear.png' ? waits.then(() => pictures.get(path)!) : Promise.resolve(pictures.get(path)!) }) };
    const drawn = (tokens: BelowTokens): [Texture | undefined, number | undefined] => [(tokens.view.children[0]?.getChildByLabel('tokenArt', true) as { texture: Texture } | null)?.texture, ringOf(tokens)?.tint];
    const tokens = new BelowTokens(slow, () => {});
    tokens.sync({ t: token({ ringColor: '#ff0000' }) }, 70, 1);
    await Promise.resolve();
    await Promise.resolve();
    expect(drawn(tokens)).toEqual([pictures.get('goblin.png'), 0xff0000]);

    tokens.sync({ t: token({ imagePath: 'bear.png', ringColor: '#0000ff', x: 240 }) }, 70, 1);
    expect(drawn(tokens)).toEqual([pictures.get('goblin.png'), 0xff0000]);
    // Where it stands is no part of its look.
    expect(tokens.view.children[0]?.x).toBe(240);
    arrive();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(drawn(tokens)).toEqual([pictures.get('bear.png'), 0x0000ff]);

    tokens.sync({ t: token({ imagePath: 'bear.png', ringColor: '#00ff00' }) }, 70, 1);
    expect(drawn(tokens)[1]).toBe(0x00ff00);
    tokens.destroy();
  });
});
