import { describe, expect, it } from 'vitest';
import type { Mask } from '../../src/cutOut/cutOut';
import { arcOver, type Arc, type RingOver } from '../../src/cutOut/overArc';

const SIDE = 200;
const RING: RingOver = { x: 100, y: 100, opening: 46, outer: 56 };

type Shape = (x: number, y: number) => boolean;
const box = (x0: number, y0: number, x1: number, y1: number): Shape => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;

function drawn(...shapes: readonly Shape[]): Mask {
  const data = new Uint8Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) if (shapes.some((shape) => shape(x, y))) data[y * SIDE + x] = 255;
  return { width: SIDE, height: SIDE, data };
}

/** Whether `arc` lets out what lies toward `degrees`. */
const shows = (arc: Arc | null, degrees: number): boolean => arc !== null && Math.abs((((degrees - arc.at + 540) % 360) + 360) % 360 - 180) <= arc.width / 2;

const BODY = box(75, 70, 125, 130);

describe('where a figure comes out over its ring', () => {
  it('leaves the ring closed over a figure that stays inside', () => {
    expect(arcOver(drawn(BODY), RING)).toBeNull();
  });

  it('opens upward for a head and keeps the legs in', () => {
    const arc = arcOver(drawn(BODY, box(88, 30, 112, 70), box(80, 130, 90, 199), box(110, 130, 120, 199)), RING);
    expect(shows(arc, 0)).toBe(true);
    expect(shows(arc, 170)).toBe(false);
    expect(shows(arc, 190)).toBe(false);
  });

  it('opens for a thin spear at the side alone', () => {
    const arc = arcOver(drawn(BODY, box(20, 98, 80, 102)), RING);
    expect(shows(arc, 270)).toBe(true);
    expect(arc!.width).toBeLessThan(90);
  });

  it('puts neither end of the slice through the art', () => {
    const arc = arcOver(drawn(BODY, (x, y) => Math.hypot(x - 100, y - 45) < 26), RING)!;
    for (const end of [arc.at - arc.width / 2 - 3, arc.at + arc.width / 2 + 3]) {
      const angle = (end * Math.PI) / 180;
      const [x, y] = [100 + Math.sin(angle) * 51, 100 - Math.cos(angle) * 51];
      expect(Math.hypot(x - 100, y - 45)).toBeGreaterThan(26);
    }
  });

  it('keeps in what goes on to the border: the rest of a cut-off body', () => {
    expect(arcOver(drawn(box(0, 75, 200, 125)), RING)).toBeNull();
  });

  it('lets nothing out that would float beside the token', () => {
    // A tail that leaves the ring below, and rises beside it with a gap between.
    const tail = [box(90, 130, 100, 175), box(25, 165, 100, 175), box(25, 60, 35, 175)];
    const arc = arcOver(drawn(BODY, ...tail, box(92, 35, 108, 70)), RING);
    expect(shows(arc, 0)).toBe(true);
    expect(shows(arc, 270)).toBe(false);
  });

  it('opens all the way round for one that comes out everywhere', () => {
    const rays: Shape = (x, y) => Math.hypot(x - 100, y - 100) < 72 && Math.round((Math.atan2(y - 100, x - 100) * 180) / Math.PI + 360) % 30 < 12;
    expect(arcOver(drawn(rays, (x, y) => Math.hypot(x - 100, y - 100) < 40), RING)?.width).toBe(360);
  });
});
