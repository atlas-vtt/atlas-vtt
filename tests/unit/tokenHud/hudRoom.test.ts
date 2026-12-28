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
  const uis = new Map(Object.keys(places).map((id): [string, HudInRoom] => [id, {
    artRadius: () => RADIUS, stackBox: () => STACK, setUnder: () => undefined, setCrowded: (on: boolean) => { if (on) crowded.add(id); else crowded.delete(id); },
  }]));
  const room = new HudRoom(() => Object.entries(places).map(([id, [x, y]]) => ({ ui: uis.get(id)!, x, y, place: 0 })));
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

  it('asks few tokens about each, also beside one that is huge', () => {
    let asked = 0;
    const tokens = Array.from({ length: 901 }, (_, i) => ({
      ui: { artRadius: () => { asked++; return i === 900 ? 600 : RADIUS; }, stackBox: () => STACK, setCrowded: () => undefined, setUnder: () => undefined }, x: 70 * (i % 30), y: 70 * Math.floor(i / 30), place: i,
    }));
    new HudRoom(() => tokens).changed();
    vi.advanceTimersByTime(200);
    expect(asked).toBeGreaterThan(900);
    expect(asked).toBeLessThan(900 * 120);
  });

  it('works nothing out once its view is gone', () => {
    const { room, crowded } = table({ upper: [0, 0], lower: [0, 70] });
    room.changed();
    room.destroy();
    vi.advanceTimersByTime(500);
    expect(crowded.size).toBe(0);
  });
});
