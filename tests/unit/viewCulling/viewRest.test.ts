import { describe, expect, it } from 'vitest';
import { BoxIndex } from '../../../src/app/pixi/viewCulling/boxIndex';
import { ViewCuller } from '../../../src/app/pixi/viewCulling/ViewCuller';
import { REST_MS, type RestClock } from '../../../src/app/pixi/viewCulling/ViewRest';
import type { Box } from '../../../src/app/vision/polygonBounds';

const box = (minX: number, minY: number, maxX: number, maxY: number): Box => ({ minX, minY, maxX, maxY });
/** A camera of `side` world pixels square around (500, 500). */
const around = (side: number): Box => box(500 - side / 2, 500 - side / 2, 500 + side / 2, 500 + side / 2);

/**
 * A culler with a clock as a view on screen has one, deciding for a grid of items every 100 px from
 * -4000 to 5000 on both axes; each render reads the camera, as the before-render hook does. Its
 * timers fire `early` ms before they are due, as a browser's may, and the render each asks for
 * comes `lag` ms after it fired.
 */
function rig({ early = 0, lag = 0 } = {}): {
  culler: ViewCuller;
  view: { camera: Box | null };
  clock: { t: number; asked: number[]; cancelled: number; armed: number };
  drawn: () => Set<string>;
  flips: string[];
  render: (camera: Box | null, after?: number) => void;
  idle: (ms: number) => void;
  lays: () => number;
} {
  const view = { camera: box(0, 0, 1000, 1000) as Box | null };
  const clock = { t: 0, asked: [] as number[], cancelled: 0, armed: 0 };
  /** The timers armed and not fired, by when they fire. */
  const timers: { at: number; fired: () => void }[] = [];
  const rest: RestClock = {
    now: () => clock.t,
    renderIn: (ms, fired) => {
      const timer = { at: clock.t + ms - early, fired };
      clock.armed++;
      timers.push(timer);
      clock.asked.push(timer.at + lag);
      return () => {
        clock.cancelled++;
        const armed = timers.indexOf(timer);
        if (armed >= 0) timers.splice(armed, 1);
        const at = clock.asked.indexOf(timer.at + lag);
        if (at >= 0) clock.asked.splice(at, 1);
      };
    },
  };
  /** Fires the timers due by now, in the order they fire. */
  const fire = (): void => {
    for (const timer of timers.filter((armed) => armed.at <= clock.t).sort((a, b) => a.at - b.at)) {
      timers.splice(timers.indexOf(timer), 1);
      timer.fired();
    }
  };
  const culler = new ViewCuller(() => ({ camera: view.camera, players: null }), rest);
  const index = new BoxIndex<string>(500);
  const culled = new Map<string, boolean>();
  const flips: string[] = [];
  let layCount = 0;
  for (let x = -4000; x <= 5000; x += 100) for (let y = -4000; y <= 5000; y += 100) index.set(`${x},${y}`, box(x - 5, y - 5, x + 5, y + 5));
  culler.track({
    drawnIn: 'pictures',
    touching: (query) => index.touching(query),
    keys: () => index.keys(),
    cull: (id, out) => {
      if ((culled.get(id) ?? false) !== out) flips.push(`${out ? '-' : '+'}${id}`);
      culled.set(id, out);
    },
    culled: () => {
      layCount++;
    },
  });
  const drawn = (): Set<string> => new Set([...index.keys()].filter((id) => !(culled.get(id) ?? false)));
  /** One frame `after` ms on (a frame by default) whose camera is `camera`. */
  const render = (camera: Box | null, after = 16): void => {
    clock.t += after;
    fire();
    // A render asked for that fell due by now is this one: the scheduler renders once a frame
    clock.asked = clock.asked.filter((due) => due > clock.t);
    view.camera = camera;
    culler.refresh();
  };
  /** Time passes with no render, then the renders asked for in it come, as the scheduler gives them. */
  const idle = (ms: number): void => {
    const end = clock.t + ms;
    for (;;) {
      const next = clock.asked.filter((due) => due <= end).sort((a, b) => a - b)[0];
      if (next === undefined) break;
      clock.asked.splice(clock.asked.indexOf(next), 1);
      render(view.camera, next - clock.t);
    }
    clock.t = end;
    fire();
  };
  return { culler, view, clock, drawn, flips, render, idle, lays: () => layCount };
}

/** The drawn items whose boxes meet `area`. */
function inside(drawn: Set<string>, area: Box): number {
  return [...drawn].filter((id) => {
    const [x, y] = id.split(',').map(Number) as [number, number];
    return x + 5 >= area.minX && x - 5 <= area.maxX && y + 5 >= area.minY && y - 5 <= area.maxY;
  }).length;
}

/** How many items lie in `area`: the whole grid's, drawn or not. */
function itemsIn(area: Box): number {
  const along = (min: number, max: number): number => Array.from({ length: 91 }, (_, i) => -4000 + i * 100).filter((x) => x + 5 >= min && x - 5 <= max).length;
  return along(area.minX, area.maxX) * along(area.minY, area.maxY);
}

describe('narrowing the drawn area while the view moves, and its margin once it rests', () => {
  it('narrows a zoom in tight around the view, drawing nothing anew on the way and all it shows each frame, and lays the margin back at rest', () => {
    const { render, idle, drawn, flips, clock, lays } = rig();
    render(around(4000));
    const wide = drawn().size;
    flips.length = 0;
    const before = lays();
    let last = 4000;
    for (let side = 4000; side >= 300; side *= 0.9) {
      render(around((last = side)));
      expect(inside(drawn(), around(side))).toBe(itemsIn(around(side)));
    }
    expect(flips.every((flip) => flip.startsWith('-'))).toBe(true);
    expect(drawn().size).toBeLessThan(wide / 8);
    expect(lays() - before).toBeLessThanOrEqual(2);
    expect(clock.asked).toHaveLength(1);

    flips.length = 0;
    idle(REST_MS + 10);
    // Laid around the camera it rested at, grown by half of it on each side; only what the margin holds came back.
    expect(drawn().size).toBe(itemsIn(around(last * 2)));
    expect(flips.length).toBeGreaterThan(0);
    expect(flips.every((flip) => flip.startsWith('+'))).toBe(true);
    expect(clock.asked).toEqual([]);
  });

  it('narrows a single zoom step tight at once, and lays the margin one rest later with one render', () => {
    const { render, idle, drawn, clock } = rig();
    render(around(1000));
    render(around(200));
    expect(drawn().size).toBe(itemsIn(around(220)));
    expect(clock.asked).toHaveLength(1);
    idle(REST_MS + 10);
    expect(drawn().size).toBe(itemsIn(around(400)));
    expect(clock.asked).toEqual([]);
  });

  it('draws what the camera comes to show at once while a narrowing waits: a zoom out or a jump', () => {
    const { render, drawn } = rig();
    render(around(1000));
    for (let side = 1000; side >= 200; side *= 0.8) render(around(side));
    render(around(6000));
    expect(inside(drawn(), around(6000))).toBe(61 * 61);
    render(box(4000, 4000, 4300, 4300));
    expect(inside(drawn(), box(4000, 4000, 4300, 4300))).toBe(16);
  });

  it('draws everything at once when the camera can no longer be read, without waiting for rest', () => {
    const { render, drawn } = rig();
    render(around(1000));
    render(around(400));
    render(null);
    expect(drawn().size).toBe(91 * 91);
  });

  it('asks for no render while nothing waits to be left out, so a view at rest renders nothing', () => {
    const { render, idle, clock, flips } = rig();
    render(around(1000));
    flips.length = 0;
    for (let x = 0; x <= 400; x += 20) render(box(x, 0, x + 1000, 1000));
    idle(5000);
    expect(clock.asked).toEqual([]);
    expect(flips).toEqual([]);
  });

  it('asks again when the view moved on before the render it asked for, and lays the margin once at rest', () => {
    const { render, idle, clock, drawn } = rig();
    render(around(1000));
    render(around(200));
    idle(100);
    render(around(180));
    idle(REST_MS - 120);
    expect(clock.asked).toHaveLength(1);
    idle(REST_MS);
    expect(drawn().size).toBe(itemsIn(around(360)));
    expect(clock.asked).toEqual([]);
  });

  it('lays the margin back after a zoom in when the timer fires a fraction early, with the render in its task or a moment later', () => {
    /** How many of `trials` zooms in left the area tight, or a render asked for, 600 ms on. */
    const stuck = (trials: number, lagUpTo: number): number => {
      let seed = 17;
      const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
      let count = 0;
      for (let trial = 0; trial < trials; trial++) {
        const { render, idle, drawn, clock, culler } = rig({ early: 0.1 + random() * 0.9, lag: random() * lagUpTo });
        render(around(1000));
        idle(300);
        render(around(200));
        expect(drawn().size).toBe(itemsIn(around(220)));
        idle(600);
        if (drawn().size !== itemsIn(around(400)) || clock.asked.length > 0) count++;
        culler.destroy();
      }
      return count;
    };
    expect(stuck(120, 1.5)).toBe(0);
    expect(stuck(40, 0)).toBe(0);
  });

  it('lays the margin with the one render its timer asked for, though the timer fired a fraction early', () => {
    const { render, idle, clock, lays } = rig({ early: 0.6 });
    render(around(1000));
    idle(300);
    render(around(200));
    const armed = clock.armed;
    const before = lays();
    idle(600);
    expect(clock.armed).toBe(armed);
    expect(lays() - before).toBe(1);
    expect(clock.asked).toEqual([]);
  });

  it('asks for nothing more once the culler is destroyed, and draws everything again', () => {
    const { culler, render, clock, drawn } = rig();
    render(around(1000));
    render(around(200));
    expect(clock.asked).toHaveLength(1);
    culler.destroy();
    expect(clock.asked).toEqual([]);
    expect(drawn().size).toBe(91 * 91);
  });
});
