// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewport } from 'pixi-viewport';
import { HudRoom, nameRoomBeside } from '../../../src/app/pixi/token-renderer/hud/HudRoom';
import type { HudInRoom } from '../../../src/app/pixi/token-renderer/hud/hudParts';

const RADIUS = 31;
/** What a medium token's name and two bars take below it. */
const STACK = { minX: -28, maxX: 28, minY: RADIUS, maxY: RADIUS + 36 };
const BAND = { minY: RADIUS - 8, maxY: RADIUS + 8 };

const WIDE = { left: -900, right: 900, top: -700, bottom: 700 };

/** Tokens at `places`, each noting what the room tells its UI. */
function table(places: Record<string, [number, number]>, zoom = 1): { room: HudRoom; crowded: Set<string>; names: Map<string, number> } {
  const crowded = new Set<string>();
  const names = new Map<string, number>();
  const uis = new Map(Object.keys(places).map((id) => [id, {
    asNeighbour: (x: number, y: number) => ({ x, y, radius: RADIUS, below: { minX: x + STACK.minX, maxX: x + STACK.maxX, minY: y + STACK.minY, maxY: y + STACK.maxY } }),
    stackBox: () => STACK, nameBand: () => (crowded.has(id) ? null : BAND), setCrowded: (on: boolean) => { if (on) crowded.add(id); else crowded.delete(id); }, setNameRoom: (usual: number) => { names.set(id, usual); },
  } as unknown as HudInRoom]));
  const at = (id: string): { x: number; y: number } => ({ x: places[id]![0], y: places[id]![1] });
  const room = new HudRoom({
    viewport: { scale: { x: zoom }, ...WIDE } as unknown as Viewport,
    ui: (id) => uis.get(id), position: at, all: () => Object.keys(places),
    touching: (box) => Object.keys(places).filter((id) => at(id).x + 40 > box.minX && at(id).x - 40 < box.maxX && at(id).y + 70 > box.minY && at(id).y - 40 < box.maxY),
  });
  return { room, crowded, names };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the room the tokens\' HUDs share', () => {
  it('has the bars of a token with another right below it leave that place, once the tokens have settled', () => {
    const { room, crowded } = table({ upper: [0, 0], lower: [0, 70], alone: [400, 0] });
    room.changed();
    vi.advanceTimersByTime(50);
    expect(crowded.size).toBe(0);
    vi.advanceTimersByTime(200);
    expect([...crowded]).toEqual(['upper']);
  });

  it('does so for each of a column but the last, whoever stands above it, and gives the place back once it is free', () => {
    const places: Record<string, [number, number]> = { top: [0, 0], middle: [0, 70], bottom: [0, 140] };
    const { room, crowded } = table(places);
    room.changed();
    vi.advanceTimersByTime(200);
    expect([...crowded]).toEqual(['top', 'middle']);
    places.bottom = [400, 140];
    room.changed();
    vi.advanceTimersByTime(200);
    expect([...crowded]).toEqual(['top']);
  });

  it('leaves neighbours\' names no more than what lies between them, and one that stands alone all it wants', () => {
    const { room, names } = table({ one: [0, 0], two: [70, 0], alone: [500, 300] });
    room.changed();
    vi.advanceTimersByTime(200);
    expect(names.get('one')).toBe(66);
    expect(names.get('two')).toBe(66);
    expect(names.get('alone')).toBeGreaterThan(200);
  });

  it('decides the same at every zoom: who gives way, and how a name is cut', () => {
    const at = (zoom: number): unknown => {
      const { room, crowded, names } = table({ one: [0, 0], two: [70, 0], under: [0, 70], alone: [500, 300] }, zoom);
      room.changed();
      vi.advanceTimersByTime(200);
      return [[...crowded], names.get('one'), names.get('two')];
    };
    expect(at(0.4)).toEqual(at(1));
    expect(at(3)).toEqual(at(1));
  });

  it('works nothing out once its view is gone', () => {
    const { room, crowded } = table({ upper: [0, 0], lower: [0, 70] });
    room.changed();
    room.destroy();
    vi.advanceTimersByTime(500);
    expect(crowded.size).toBe(0);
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
