// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HudRoom } from '../../../src/app/pixi/token-renderer/hud/HudRoom';
import type { HudInRoom } from '../../../src/app/pixi/token-renderer/hud/hudParts';

const RADIUS = 31;
/** What a medium token's name and two bars take below it. */
const STACK = { minX: -28, maxX: 28, minY: RADIUS, maxY: RADIUS + 36 };

/** Tokens at `places`, each noting what the room tells its UI. */
function table(places: Record<string, [number, number]>): { room: HudRoom; crowded: Set<string> } {
  const crowded = new Set<string>();
  const uis = new Map(Object.keys(places).map((id) => [id, {
    asNeighbour: (x: number, y: number) => ({ x, y, radius: RADIUS, below: { minX: x + STACK.minX, maxX: x + STACK.maxX, minY: y + STACK.minY, maxY: y + STACK.maxY } }),
    stackBox: () => STACK, setCrowded: (on: boolean) => { if (on) crowded.add(id); else crowded.delete(id); },
  } as unknown as HudInRoom]));
  const at = (id: string): { x: number; y: number } => ({ x: places[id]![0], y: places[id]![1] });
  const room = new HudRoom({
    ui: (id) => uis.get(id), position: at, all: () => Object.keys(places),
    touching: (box) => Object.keys(places).filter((id) => at(id).x + 40 > box.minX && at(id).x - 40 < box.maxX && at(id).y + 70 > box.minY && at(id).y - 40 < box.maxY),
  });
  return { room, crowded };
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

  it('works nothing out once its view is gone', () => {
    const { room, crowded } = table({ upper: [0, 0], lower: [0, 70] });
    room.changed();
    room.destroy();
    vi.advanceTimersByTime(500);
    expect(crowded.size).toBe(0);
  });
});
