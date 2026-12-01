import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { artFollowsView } from '../../../src/app/pixi/token-renderer/artInView';
import { TokenBoxes } from '../../../src/app/pixi/token-renderer/tokenBoxes';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import type { ShownView } from '../../../src/app/pixi/utils/shownView';
import { ViewCuller } from '../../../src/app/pixi/viewCulling/ViewCuller';

/** Tokens 60 px across whose art holds start seen, as the art cache hands them out, under a camera of 1000 px that moves. */
function rig(culled: boolean): { seen(id: string): boolean; make(id: string, x: number, y: number): void; look(x: number): void } {
  const sprites: Record<string, TokenGroupContainer> = {};
  const seen: Record<string, boolean> = {};
  const boxes = new TokenBoxes({ sprite: (id) => sprites[id] ?? null, ui: () => null });
  const view: { camera: ShownView['camera'] } = { camera: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 } };
  const culler = new ViewCuller(() => ({ camera: view.camera, players: null }));
  if (culled) boxes.cullWith(culler);
  culler.refresh();
  const drawn = artFollowsView(boxes, (id) => sprites[id] ?? null);
  return {
    seen: (id) => seen[id]!,
    make: (id, x, y) => {
      seen[id] = true;
      const artHold = { setSeen: (next: boolean): void => void (seen[id] = next) };
      const sprite = Object.assign(new Container(), { tokenSize: 60, artHold }) as unknown as TokenGroupContainer;
      sprites[id] = sprite;
      sprite.position.set(x, y);
      boxes.drawn(id);
      drawn(id);
    },
    look: (x) => {
      view.camera = { minX: x, minY: 0, maxX: x + 1000, maxY: 1000 };
      culler.refresh();
    },
  };
}

describe('a token\'s moving art and the view', () => {
  it('asks for no frames for a token made out of view, until the token comes into view', () => {
    const map = rig(true);
    map.make('near', 500, 500);
    map.make('far', 9000, 500);
    expect(map.seen('near')).toBe(true);
    expect(map.seen('far')).toBe(false);

    map.look(8500);
    expect(map.seen('far')).toBe(true);
    expect(map.seen('near')).toBe(false);

    map.look(0);
    expect(map.seen('far')).toBe(false);
    expect(map.seen('near')).toBe(true);
  });

  it('keeps every token\'s art seen where nothing culls', () => {
    const map = rig(false);
    map.make('far', 9000, 500);
    expect(map.seen('far')).toBe(true);
  });
});
