// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewport } from 'pixi-viewport';
import { HudRoom, nameRoomBeside } from '../../../src/app/pixi/token-renderer/hud/HudRoom';
import type { HudInRoom, PanelRoom } from '../../../src/app/pixi/token-renderer/hud/hudParts';

const RADIUS = 31;
const PANEL_ROOM: PanelRoom = { radius: RADIUS, clearance: 15, reachUp: 20, reachSide: 20, halfWidth: 90, height: 90, header: 0, wings: 0 };
/** What a medium token's name and two bars take below it. */
const STACK = { minX: -28, maxX: 28, minY: RADIUS, maxY: RADIUS + 36 };
const BAND = { minY: RADIUS - 8, maxY: RADIUS + 8 };

const WIDE = { left: -900, right: 900, top: -700, bottom: 700 };
/** A view with room for a panel under a token in its middle and nowhere else. */
const NARROW = { left: -120, right: 120, top: -100, bottom: 200 };

/** Tokens at `places`, each noting what the room tells its UI. */
function table(places: Record<string, [number, number]>, view = WIDE): { room: HudRoom; aside: Set<string>; tucked: Set<string>; names: Map<string, number>; above: Set<string> } {
  const aside = new Set<string>();
  const tucked = new Set<string>();
  const names = new Map<string, number>();
  const above = new Set<string>();
  const mark = (set: Set<string>, id: string) => (on: boolean): void => { if (on) set.add(id); else set.delete(id); };
  const uis = new Map(Object.keys(places).map((id) => [id, {
    asNeighbour: (x: number, y: number) => ({ x, y, radius: RADIUS, below: { minX: x + STACK.minX, maxX: x + STACK.maxX, minY: y + STACK.minY, maxY: y + STACK.maxY } }),
    untuckedBox: () => STACK, nameBand: () => (!tucked.has(id) ? BAND : above.has(id) ? { minY: -RADIUS - 24, maxY: -RADIUS - 5 } : null), setAside: mark(aside, id), setTucked: mark(tucked, id), bandAboveHead: () => ({ minY: -RADIUS - 24, maxY: -RADIUS - 5 }), setRoomAbove: mark(above, id), setNameRoom: (width: number) => { names.set(id, width); },
  } as unknown as HudInRoom]));
  const at = (id: string): { x: number; y: number } => ({ x: places[id]![0], y: places[id]![1] });
  const room = new HudRoom({
    viewport: { scale: { x: 1 }, ...view } as unknown as Viewport,
    ui: (id) => uis.get(id), position: at, keepBelow: () => false, all: () => Object.keys(places),
    touching: (box) => Object.keys(places).filter((id) => at(id).x + 40 > box.minX && at(id).x - 40 < box.maxX && at(id).y + 70 > box.minY && at(id).y - 40 < box.maxY),
  });
  return { room, aside, tucked, names, above };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the room the tokens\' HUDs share', () => {
  it('has the names and bars under an open panel give way, and come back once it closed', () => {
    const { room, aside } = table({ hero: [0, 0], beside: [70, 0], far: [600, 0] }, NARROW);
    room.open('hero', PANEL_ROOM);
    expect([...aside]).toEqual(['beside']);
    room.close('hero');
    expect([...aside]).toEqual([]);
  });

  it('keeps who two panels cover aside until both are closed', () => {
    const { room, aside } = table({ left: [-10, 0], between: [0, -10], right: [10, 0] }, NARROW);
    room.open('left', PANEL_ROOM);
    room.open('right', PANEL_ROOM);
    expect(aside.has('between')).toBe(true);
    room.close('left');
    expect(aside.has('between')).toBe(true);
    room.close('right');
    expect(aside.has('between')).toBe(false);
  });

  it('tucks the bars of a token with another right below it in, once the tokens have settled', () => {
    const { room, tucked } = table({ upper: [0, 0], lower: [0, 70], alone: [400, 0] });
    room.changed();
    vi.advanceTimersByTime(50);
    expect(tucked.size).toBe(0);
    vi.advanceTimersByTime(200);
    expect([...tucked]).toEqual(['upper']);
  });

  it('puts the name and bars of such a token over its head where nobody stands, and leaves them on its own art where someone does', () => {
    const { room, above, tucked } = table({ top: [0, 0], middle: [0, 70], bottom: [0, 140] });
    room.changed();
    vi.advanceTimersByTime(200);
    expect([...tucked]).toEqual(['top', 'middle']);
    expect(above.has('top')).toBe(true);
    expect(above.has('middle')).toBe(false);
  });

  it('leaves neighbours\' names no more than what lies between them, and one that stands alone all it wants', () => {
    const { room, names } = table({ one: [0, 0], two: [70, 0], alone: [500, 300] });
    room.changed();
    vi.advanceTimersByTime(200);
    expect(names.get('one')).toBe(66);
    expect(names.get('two')).toBe(66);
    expect(names.get('alone')).toBeGreaterThan(200);
  });

  it('works nothing out once its view is gone', () => {
    const { room, tucked } = table({ upper: [0, 0], lower: [0, 70] });
    room.changed();
    room.destroy();
    vi.advanceTimersByTime(500);
    expect(tucked.size).toBe(0);
  });
});

describe('how wide a name may be beside a neighbour', () => {
  it('ends before the neighbour\'s art where it reaches into the name\'s row', () => {
    const width = nameRoomBeside({ x: 70, y: 31 }, BAND, RADIUS, null, 4);
    expect(width).toBe(2 * (70 - RADIUS - 4));
  });

  it('is free where neither the neighbour nor its name lies in the row', () => {
    expect(nameRoomBeside({ x: 70, y: 200 }, BAND, RADIUS, BAND, 4)).toBe(Infinity);
  });
});
