import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { TokenBoxes } from '../../../src/app/pixi/token-renderer/tokenBoxes';
import type { TokenGroupContainer } from '../../../src/app/pixi/token-renderer/types';
import type { ShownView } from '../../../src/app/pixi/utils/shownView';
import { ViewCuller } from '../../../src/app/pixi/viewCulling/ViewCuller';

/** Tokens 60 px across as the token renderer files them, heard by a listener, and maybe a culler with a camera that moves. */
function rig(culled: boolean): {
  boxes: TokenBoxes;
  heard: string[];
  culler: ViewCuller;
  stop: () => void;
  view: { camera: ShownView['camera'] };
  put(id: string, x: number, y: number): void;
  sprite(id: string): TokenGroupContainer;
  /** The UI drawn with each token, around its centre, as `TokenUIRenderer` draws it. */
  uis: Record<string, Container>;
} {
  const sprites: Record<string, TokenGroupContainer> = {};
  const uis: Record<string, Container> = {};
  const boxes = new TokenBoxes({ sprite: (id) => sprites[id] ?? null, ui: (id) => uis[id] ?? null });
  const heard: string[] = [];
  boxes.watch((id, shown) => heard.push(`${shown ? 'in' : 'out'}:${id}`));
  const view: { camera: ShownView['camera'] } = { camera: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 } };
  const culler = new ViewCuller(() => ({ camera: view.camera, players: null }));
  const stop = culled ? boxes.cullWith(culler) : (): void => undefined;
  culler.refresh();
  return {
    boxes, heard, culler, stop, view,
    // A token made, or moved as `TokenPlaces` moves it: its sprite stands there, then the index hears of it.
    put: (id, x, y) => {
      const known = sprites[id];
      const sprite = known ?? (Object.assign(new Container(), { tokenSize: 60 }) as unknown as TokenGroupContainer);
      sprites[id] = sprite;
      sprite.position.set(x, y);
      if (known) boxes.moved(id);
      else boxes.drawn(id);
    },
    sprite: (id) => sprites[id]!,
    uis,
  };
}

describe('hearing a token come into view and leave it', () => {
  it('hears nothing of a token that comes onto the map out of view, then hears it come in and leave as it moves', () => {
    const s = rig(true);
    s.put('scout', 3000, 500);
    expect(s.heard).toEqual([]);
    expect(s.boxes.shows('scout')).toBe(false);
    expect(s.sprite('scout').renderable).toBe(false);
    s.put('scout', 1400, 500);
    expect(s.boxes.shows('scout')).toBe(true);
    s.put('scout', 1450, 500);
    s.put('scout', 3000, 500);
    expect(s.heard).toEqual(['in:scout', 'out:scout']);
  });

  it('hears tokens come in and leave as the camera jumps, and nothing as it pans inside the drawn area', () => {
    const s = rig(true);
    s.put('home', 500, 500);
    s.put('far', 5000, 5000);
    s.heard.length = 0;
    s.view.camera = { minX: 200, minY: 200, maxX: 1200, maxY: 1200 };
    s.culler.refresh();
    expect(s.heard).toEqual([]);
    s.view.camera = { minX: 4500, minY: 4500, maxX: 5500, maxY: 5500 };
    s.culler.refresh();
    expect(s.heard.sort()).toEqual(['in:far', 'out:home']);
  });

  it('hears a token in view leave when it leaves the map, and nothing of one out of view', () => {
    const s = rig(true);
    s.put('near', 500, 500);
    s.put('far', 5000, 5000);
    s.heard.length = 0;
    s.boxes.gone('near');
    s.boxes.gone('far');
    expect(s.heard).toEqual(['out:near']);
  });

  it('hears nothing of a picture of the whole scene, which draws every token for one render', () => {
    const s = rig(true);
    s.put('far', 5000, 5000);
    const restore = s.culler.showFor(null);
    expect(s.sprite('far').renderable).toBe(true);
    restore();
    expect(s.sprite('far').renderable).toBe(false);
    expect(s.heard).toEqual([]);
  });

  it('hears every token left out come in once the culler stops, as without one every token on the map is in view', () => {
    const s = rig(true);
    s.put('near', 500, 500);
    s.put('far', 5000, 5000);
    s.heard.length = 0;
    s.stop();
    expect(s.heard).toEqual(['in:far']);
    expect(s.boxes.shows('far')).toBe(true);
    expect(s.sprite('far').renderable).toBe(true);
  });

  it('hears every token come and go with the map while no culler decides, and all leave when the map does', () => {
    const s = rig(false);
    s.put('a', 500, 500);
    s.put('b', 9000, 9000);
    s.put('a', 600, 500);
    s.boxes.gone('a');
    expect(s.heard).toEqual(['in:a', 'in:b', 'out:a']);
    s.boxes.clear();
    expect(s.heard.at(-1)).toBe('out:b');
    expect(s.boxes.shows('b')).toBe(false);
  });

  it('draws a token whose UI comes to reach into the view once it is measured again, and never files one that left the map', () => {
    const s = rig(true);
    const name = new Graphics().rect(-20, 30, 40, 10).fill(0xffffff);
    s.uis.hero = new Container({ children: [name] });
    s.put('hero', 1700, 500);
    expect(s.boxes.shows('hero')).toBe(false);
    // Selected at a far zoom: its name, which keeps its size on screen, reaches 400 world px to either side
    name.clear().rect(-400, 30, 800, 60).fill(0xffffff);
    s.boxes.resized('hero');
    expect(s.boxes.shows('hero')).toBe(true);
    expect(s.sprite('hero').renderable).toBe(true);
    expect(s.uis.hero!.renderable).toBe(true);
    name.clear().rect(-20, 30, 40, 10).fill(0xffffff);
    s.boxes.resized('hero');
    expect(s.boxes.shows('hero')).toBe(false);
    s.boxes.gone('hero');
    s.heard.length = 0;
    s.boxes.resized('hero');
    expect(s.heard).toEqual([]);
    expect(s.boxes.touching({ minX: 1000, minY: 0, maxX: 3000, maxY: 1000 })).toEqual([]);
  });
});
