import { Container } from 'pixi.js';
import { expect, it } from 'vitest';
import { SpriteFactory } from '../../src/app/pixi/token-renderer/SpriteFactory';
import { followTokenLooks, lookInputsChanged } from '../../src/app/pixi/token-renderer/tokenLookFollower';
import type { TokenGroupContainer } from '../../src/app/pixi/token-renderer/types';
import { installLookSource, type LookSubject } from '../../src/app/tokenLooks/lookSource';
import type { LookChange } from '../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../src/app/types';

const token = (id: string, changes: Partial<TokenEntity> = {}): TokenEntity => ({ kind: 'token', id, x: 0, y: 0, imagePath: `${id}.png`, ...changes } as TokenEntity);

it('draws again only the tokens a change of the looks names, and every token for a change of all', () => {
  let tell: (change: LookChange<LookSubject>) => void = () => undefined;
  const restore = installLookSource({
    shownLook: () => ({ ring: null, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, effects: [] }),
    defaultRing: () => null,
    pictureUrl: () => null,
    onChange: (listener) => {
      tell = listener;
      return () => { tell = () => undefined; };
    },
  });
  const tokens = { a: token('a', { assetId: 'goblin' }), b: token('b'), c: token('c', { assetId: 'goblin' }) };
  const groups = Object.fromEntries(Object.keys(tokens).map((id) => [id, Object.assign(new Container(), { tokenId: id }) as TokenGroupContainer]));
  const redrawn: string[] = [];
  const stop = followTokenLooks(new SpriteFactory({ getOptions: () => ({ size: 70 }) } as never), {
    tokens: () => tokens,
    sprite: (id) => groups[id] ?? null,
    redraw: (subject) => redrawn.push(subject.id),
    redrawn: () => undefined,
  });
  tell({ all: false, touches: (subject) => subject.assetId === 'goblin' });
  expect(redrawn).toEqual(['a', 'c']);
  redrawn.length = 0;
  tell({ all: true, touches: () => true });
  expect(redrawn).toEqual(['a', 'b', 'c']);
  redrawn.length = 0;
  stop();
  tell({ all: true, touches: () => true });
  expect(redrawn).toEqual([]);
  restore();
});

it('counts what a look is drawn from as a change, and a move as none', () => {
  const before = token('a', { ringColor: '#ff0000' });
  expect(lookInputsChanged({ ...before, x: 40 }, before)).toBe(false);
  expect(lookInputsChanged({ ...before, look: { ring: null } }, before)).toBe(true);
  expect(lookInputsChanged({ ...before, assetId: 'other' }, before)).toBe(true);
  expect(lookInputsChanged({ ...before, ringColor: '#00ff00' }, before)).toBe(true);
  expect(lookInputsChanged({ ...before, showRing: false }, before)).toBe(true);
  expect(lookInputsChanged(before, undefined)).toBe(true);
});
