import { describe, expect, it } from 'vitest';
import { GESTURE_GAP_MS, WheelTurns } from '../../src/ui/read/wheelTurns';

/** The wheel's events as a mouse and a trackpad send them, and the turns they make. */

type Event = readonly [at: number, pixels: number];

/** The steps a stream of wheel events turns, the spread free to turn from where each gesture begins unless `free` says. */
function turnsOf(events: readonly Event[], free: (down: boolean, at: number) => boolean = () => true): number[] {
  const turns = new WheelTurns();
  return events.flatMap(([at, pixels]) => {
    const step = turns.take(pixels, at, (down) => free(down, at));
    return step === 0 ? [] : [step];
  });
}

/** A mouse's notches, `gap` ms apart, each `pixels` down (up where negative). */
const notches = (count: number, pixels: number, gap: number, from = 0): Event[] => Array.from({ length: count }, (_, at) => [from + at * gap, pixels] as const);

/** A trackpad's swipe and its inertia: 16 ms apart, from `start` pixels down, each a little less, until under a pixel. */
function swipe(start: number, from = 0): Event[] {
  const events: Event[] = [];
  for (let pixels = start, at = from; Math.abs(pixels) >= 0.5; pixels *= 0.92, at += 16) events.push([at, pixels]);
  return events;
}

describe('the wheel turning pages', () => {
  it('turns once for each notch of a mouse\'s wheel that comes on its own', () => {
    expect(turnsOf(notches(3, 100, 400))).toEqual([1, 1, 1]);
    expect(turnsOf(notches(2, -120, 400))).toEqual([-1, -1]);
  });

  it('turns once for a trackpad\'s swipe with all its inertia, and once again for the next swipe', () => {
    const first = swipe(40);
    const last = first.at(-1)?.[0] ?? 0;
    expect([first.length > 30, turnsOf([...first, ...swipe(-40, last + GESTURE_GAP_MS + 50)])]).toEqual([true, [1, -1]]);
  });

  it('turns nothing for a twitch under a turn\'s worth', () => {
    expect(turnsOf([[0, 6], [16, 8], [32, 5]])).toEqual([]);
  });

  it('zoomed in, turns nothing in a gesture that began where the pan could go on, and turns in the next once the pan stands at the end', () => {
    const panning = notches(6, 100, 40);
    const atEndFrom = 1000;
    const next = notches(1, 100, 40, atEndFrom);
    expect(turnsOf([...panning, ...next], (_down, at) => at >= atEndFrom)).toEqual([1]);
  });
});
