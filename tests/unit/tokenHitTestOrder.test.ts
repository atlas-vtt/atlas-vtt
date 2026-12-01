import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { TokenRenderer } from '../../src/app/pixi/TokenRenderer';
import { TokenBoxes } from '../../src/app/pixi/token-renderer/tokenBoxes';
import { computeTokenPixelSize } from '../../src/app/pixi/token-renderer/tokenSizing';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { random } from '../helpers/hashCorpus';

const tokens = {
  old: { id: 'old', x: 0, y: 0, size: 1 },
  spawned: { id: 'spawned', x: 0, y: 0, size: 1 },
  aside: { id: 'aside', x: 500, y: 0, size: 1 },
};

/** Where the groups are drawn, as the token renderer files them: a medium token on a 70 px grid each. */
function boxesOf(sprites: Record<string, Container>): TokenBoxes {
  const boxes = new TokenBoxes({ sprite: (id) => (sprites[id] as TokenGroupContainer | undefined) ?? null, ui: () => null });
  for (const [id, group] of Object.entries(sprites)) {
    Object.assign(group, { tokenSize: computeTokenPixelSize(70, 1) });
    boxes.drawn(id);
  }
  return boxes;
}

/** Token groups in the order the store lists them; `drawn` is the order the token layer draws them in, bottom first. */
function hitTest(drawn: (keyof typeof tokens)[], x: number, y: number): string | null {
  const tokenContainer = new Container();
  const tokenSprites: Record<string, Container> = {};
  for (const token of Object.values(tokens)) {
    const group = new Container();
    group.position.set(token.x, token.y);
    tokenSprites[token.id] = group;
  }
  for (const id of drawn) tokenContainer.addChild(tokenSprites[id]);

  const harness = {
    store: { getState: () => ({ objects: { tokens } }) },
    gridSystem: { getOptions: () => ({ size: 70 }) },
    tokenSprites,
    tokenContainer,
    boxes: boxesOf(tokenSprites),
  };
  return TokenRenderer.prototype.hitTestTokens.call(harness, x, y);
}

describe('hitTestTokens', () => {
  it('picks the token drawn on top of a pile', () => {
    expect(hitTest(['old', 'spawned', 'aside'], 0, 0)).toBe('spawned');
    expect(hitTest(['spawned', 'old', 'aside'], 0, 0)).toBe('old');
  });

  it('picks a token that lies alone and nothing on empty ground', () => {
    expect(hitTest(['old', 'spawned', 'aside'], 500, 0)).toBe('aside');
    expect(hitTest(['old', 'spawned', 'aside'], 250, 0)).toBeNull();
  });

  it('skips a hidden token on top', () => {
    const tokenContainer = new Container();
    const old = new Container();
    const hidden = new Container();
    hidden.visible = false;
    tokenContainer.addChild(old, hidden);
    const harness = {
      store: { getState: () => ({ objects: { tokens } }) },
      gridSystem: { getOptions: () => ({ size: 70 }) },
      tokenSprites: { old, spawned: hidden },
      tokenContainer,
      boxes: boxesOf({ old, spawned: hidden }),
    };
    expect(TokenRenderer.prototype.hitTestTokens.call(harness, 0, 0)).toBe('old');
  });

  it('finds through the index what a loop over every token finds, as tokens of every size move', () => {
    const rand = random(3);
    const record: Record<string, { id: string; x: number; y: number; size: number }> = {};
    const tokenContainer = new Container();
    const tokenSprites: Record<string, TokenGroupContainer> = {};
    for (let i = 0; i < 300; i++) {
      const token = { id: `t${i}`, x: rand() * 3000, y: rand() * 3000, size: [0.5, 1, 1, 2, 3][i % 5]! };
      record[token.id] = token;
      const group = Object.assign(new Container(), { tokenSize: computeTokenPixelSize(70, token.size) }) as unknown as TokenGroupContainer;
      group.position.set(token.x, token.y);
      group.visible = i % 7 !== 0;
      tokenSprites[token.id] = group;
      tokenContainer.addChild(group);
    }
    const boxes = new TokenBoxes({ sprite: (id) => tokenSprites[id] ?? null, ui: () => null });
    for (const id of Object.keys(tokenSprites)) boxes.drawn(id);
    const harness = { store: { getState: () => ({ objects: { tokens: record } }) }, gridSystem: { getOptions: () => ({ size: 70 }) }, tokenSprites, tokenContainer, boxes };
    // The layer draws them in the order they were added: the last one at a point lies on top.
    const order = Object.keys(tokenSprites);
    const brute = (x: number, y: number): string | null => {
      let top: string | null = null;
      for (const id of order) {
        const group = tokenSprites[id]!;
        if (group.visible && Math.hypot(x - group.x, y - group.y) <= computeTokenPixelSize(70, record[id]!.size) / 2) top = id;
      }
      return top;
    };
    for (let step = 0; step < 600; step++) {
      const id = `t${Math.floor(rand() * 300)}`;
      tokenSprites[id]!.position.set(rand() * 3000, rand() * 3000);
      boxes.moved(id);
      const near = record[`t${Math.floor(rand() * 300)}`]!;
      const sprite = tokenSprites[near.id]!;
      const [x, y] = step % 2 ? [sprite.x + (rand() - 0.5) * 80, sprite.y + (rand() - 0.5) * 80] : [rand() * 3000, rand() * 3000];
      expect(TokenRenderer.prototype.hitTestTokens.call(harness, x, y)).toBe(brute(x, y));
    }
  });
});
