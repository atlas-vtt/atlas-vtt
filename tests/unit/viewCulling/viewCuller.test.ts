import { describe, expect, it } from 'vitest';
import { BoxIndex } from '../../../src/app/pixi/viewCulling/boxIndex';
import { ViewCuller, type CulledIn, type CulledKind } from '../../../src/app/pixi/viewCulling/ViewCuller';
import { CULL_MARGIN, type ShownView } from '../../../src/app/pixi/utils/shownView';
import type { Box } from '../../../src/app/vision/polygonBounds';

const box = (minX: number, minY: number, maxX: number, maxY: number): Box => ({ minX, minY, maxX, maxY });
const at = (x: number, y: number, half = 10): Box => box(x - half, y - half, x + half, y + half);

/** Items of one kind as a renderer holds them: filed in a real index, each drawn or left out. */
class Items {
  readonly index = new BoxIndex<string>(100);
  readonly culled = new Map<string, boolean>();
  /** Every change of an item's drawing, in order. */
  readonly flips: string[] = [];
  layouts = 0;
  heard: string[] = [];
  kind!: CulledKind;
  reachWorld = 0;

  constructor(readonly drawnIn: CulledIn) {}

  touching(query: Box): string[] {
    return this.index.touching(query);
  }
  keys(): Iterable<string> {
    return this.index.keys();
  }
  cull(id: string, culled: boolean): void {
    if ((this.culled.get(id) ?? false) !== culled) this.flips.push(`${culled ? '-' : '+'}${id}`);
    this.culled.set(id, culled);
  }
  reach(zoomOut: number): number {
    return this.reachWorld * zoomOut;
  }
  layout(): void {
    this.layouts++;
  }
  /** Files `id` at `where` and tells the culler, as a renderer does when an item is made or moves. */
  place(id: string, where: Box): void {
    this.index.set(id, where);
    this.kind.placed(id, where);
  }
  remove(id: string): void {
    this.index.delete(id);
    this.kind.removed(id);
  }
  drawn(): string[] {
    return [...this.index.keys()].filter((id) => !(this.culled.get(id) ?? false)).sort();
  }
}

/** A view with a camera of `width` × `height` world pixels at (`x`, `y`) and, maybe, a player window's frame. */
function rig(drawnIn: CulledIn = 'pictures'): { culler: ViewCuller; items: Items; view: ShownView & { set(next: Partial<ShownView>): void } } {
  const view = {
    camera: box(0, 0, 1000, 1000) as Box | null,
    players: null as Box | null,
    set(next: Partial<ShownView>): void {
      Object.assign(view, next);
    },
  };
  const culler = new ViewCuller(() => ({ camera: view.camera, players: view.players }));
  const items = new Items(drawnIn);
  items.kind = culler.track({
    drawnIn,
    touching: (query) => items.touching(query),
    keys: () => items.keys(),
    cull: (id, culled) => items.cull(id, culled),
    reach: (zoomOut) => items.reach(zoomOut),
    culled: () => items.layout(),
  });
  items.kind.watch((id, shown) => items.heard.push(`${shown ? 'in' : 'out'}:${id}`));
  return { culler, items, view };
}

/** A row of items every 250 px along y = 500, from x = -2000 to x = 4000: a1 at -2000, a2 at -1750 and so on. */
function row(items: Items): void {
  for (let i = 0; i <= 24; i++) items.place(`a${i}`, at(-2000 + i * 250, 500));
}

describe('which items a view draws', () => {
  it('draws everything until the view is read, then what the camera and a margin of half the view around it hold', () => {
    const { culler, items } = rig();
    row(items);
    expect(items.drawn()).toHaveLength(25);
    culler.refresh();
    // The camera shows 0..1000; with half of it on each side, -500..1500 is drawn.
    expect(items.drawn()).toEqual(['a10', 'a11', 'a12', 'a13', 'a14', 'a6', 'a7', 'a8', 'a9'].sort());
    expect(CULL_MARGIN).toBe(0.5);
  });

  it('draws and leaves out nothing while the camera pans inside the drawn area', () => {
    const { culler, items, view } = rig();
    row(items);
    culler.refresh();
    items.flips.length = 0;
    for (let x = 0; x <= 500; x += 25) {
      view.set({ camera: box(x, 0, x + 1000, 1000) });
      culler.refresh();
    }
    expect(items.flips).toEqual([]);
  });

  it('lays the area around the camera again once it leaves it, drawing and leaving out only what crossed its edge', () => {
    const { culler, items, view } = rig();
    row(items);
    culler.refresh();
    items.flips.length = 0;
    view.set({ camera: box(501, 0, 1501, 1000) });
    culler.refresh();
    // Now 1..2001 is drawn: a6 (-500) and a7 (-250) leave, a8 (0) reaches it by its edge, a15 (1750) and a16 (2000) come.
    expect(items.flips.sort()).toEqual(['+a15', '+a16', '-a6', '-a7']);
    expect(items.heard.slice(-4).sort()).toEqual(['in:a15', 'in:a16', 'out:a6', 'out:a7']);
  });

  it('narrows the area after zooming in far enough that most of it lies off screen, and widens it zooming out', () => {
    const { culler, items, view } = rig();
    row(items);
    culler.refresh();
    view.set({ camera: box(400, 400, 600, 600) });
    culler.refresh();
    // 300..700 is drawn: a10 (500), and not a11, whose box begins at 740.
    expect(items.drawn()).toEqual(['a10']);
    view.set({ camera: box(-1000, -1000, 2000, 2000) });
    culler.refresh();
    // -2500..3500: a0 (-2000) to a22 (3500).
    expect(items.drawn()).toHaveLength(23);
  });

  it('draws what the player window frames far from the camera for every picture, and none of the canvas\'s own marks there', () => {
    const shared = rig('pictures');
    const marks = rig('canvas');
    for (const { culler, items, view } of [shared, marks]) {
      row(items);
      view.set({ players: box(3000, 0, 4000, 1000) });
      culler.refresh();
    }
    expect(shared.items.drawn()).toContain('a20');
    expect(marks.items.drawn()).not.toContain('a20');
    expect(marks.items.drawn()).toContain('a8');
  });

  it('leaves out what only the player window showed once it closes', () => {
    const { culler, items, view } = rig();
    row(items);
    view.set({ players: box(3000, 0, 4000, 1000) });
    culler.refresh();
    view.set({ players: null });
    culler.refresh();
    expect(items.drawn()).not.toContain('a20');
    expect(items.heard).toContain('out:a20');
  });

  it('draws an item that moves into the area at once and leaves it out as it moves away, telling who listens', () => {
    const { culler, items } = rig();
    culler.refresh();
    items.place('hero', at(3000, 500));
    expect(items.drawn()).toEqual([]);
    expect(items.heard).toEqual([]);
    items.place('hero', at(1400, 500));
    expect(items.drawn()).toEqual(['hero']);
    items.place('hero', at(1450, 500));
    items.place('hero', at(3000, 500));
    expect(items.drawn()).toEqual([]);
    expect(items.heard).toEqual(['in:hero', 'out:hero']);
  });

  it('tells of a new item that comes in the area, and never of one that comes outside it', () => {
    const { culler, items } = rig();
    culler.refresh();
    items.place('near', at(100, 100));
    items.place('far', at(9000, 100));
    expect(items.heard).toEqual(['in:near']);
    expect(items.culled.get('far')).toBe(true);
  });

  it('draws everything of a picture of the whole scene while it renders, and tells nobody', () => {
    const { culler, items } = rig();
    row(items);
    culler.refresh();
    const heard = items.heard.length;
    const restore = culler.showFor(null);
    expect(items.drawn()).toHaveLength(25);
    restore();
    expect(items.drawn()).toHaveLength(9);
    expect(items.heard).toHaveLength(heard);
  });

  it('draws for a picture only what lies outside the area, and nothing for one the area holds', () => {
    const { culler, items } = rig();
    row(items);
    culler.refresh();
    items.flips.length = 0;
    culler.showFor(box(0, 0, 1000, 1000))();
    expect(items.flips).toEqual([]);
    const restore = culler.showFor(box(2900, 0, 3600, 1000));
    expect([...items.flips].sort()).toEqual(['+a20', '+a21', '+a22']);
    restore();
    expect(items.flips.slice(3).sort()).toEqual(['-a20', '-a21', '-a22']);
  });

  it('never draws the canvas\'s own marks for a picture', () => {
    const { culler, items } = rig('canvas');
    row(items);
    culler.refresh();
    const restore = culler.showFor(null);
    expect(items.drawn()).toHaveLength(9);
    restore();
  });

  it('draws an item filed by its point while what it draws around itself may reach the area, zooming out included', () => {
    const { culler, items } = rig('canvas');
    items.reachWorld = 100;
    culler.refresh();
    // The area ends at 1500; the reach, doubled for a zoom out the area still serves, takes items up to 1700.
    items.place('pin', box(1690, 500, 1690, 500));
    items.place('far', box(1710, 500, 1710, 500));
    expect(items.drawn()).toEqual(['pin']);
  });

  it('tells that an item left when it is removed, and leaves its object as it is', () => {
    const { culler, items } = rig();
    row(items);
    culler.refresh();
    items.flips.length = 0;
    items.remove('a10');
    expect(items.heard).toContain('out:a10');
    expect(items.flips).toEqual([]);
    expect(items.kind.shows('a10')).toBe(false);
  });

  it('tells that every item left when all are taken away at once', () => {
    const { culler, items } = rig();
    row(items);
    culler.refresh();
    items.heard = [];
    items.index.clear();
    items.kind.cleared();
    expect(items.heard.filter((heard) => heard.startsWith('out:'))).toHaveLength(9);
    items.heard = [];
    items.place('a1', at(100, 100));
    expect(items.heard).toEqual(['in:a1']);
  });

  it('draws everything again when it no longer decides, and when the camera cannot be read', () => {
    const lost = rig();
    row(lost.items);
    lost.culler.refresh();
    lost.view.set({ camera: null });
    lost.culler.refresh();
    expect(lost.items.drawn()).toHaveLength(25);

    const released = rig();
    row(released.items);
    released.culler.refresh();
    released.culler.destroy();
    expect(released.items.drawn()).toHaveLength(25);
    released.culler.refresh();
    expect(released.items.drawn()).toHaveLength(25);
  });

  it('lays out what depends on the drawn items once per change, and not for a step that changes nothing', () => {
    const { culler, items, view } = rig();
    row(items);
    culler.refresh();
    const layouts = items.layouts;
    view.set({ camera: box(100, 0, 1100, 1000) });
    culler.refresh();
    expect(items.layouts).toBe(layouts);
    view.set({ camera: box(2000, 0, 3000, 1000) });
    culler.refresh();
    expect(items.layouts).toBe(layouts + 1);
  });
});
