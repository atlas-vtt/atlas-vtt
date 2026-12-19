import { describe, expect, it } from 'vitest';
import { SpreadGlide, type GlideHost, type Point, type SpreadFrame, type Transform } from '../../src/ui/read/spreadGlide';
import { clampStart } from '../../src/ui/read/spreadZoom';

/** A view 400 × 300 with content (800 × 600 unless given) at zoom 1, laid out and scrolled as a browser would. */
class FakeView {
  zoom: number;
  scroll: Point;
  transform: Transform | null = null;
  commits: number[] = [];
  goals: (number | null)[] = [];
  frames: ((now: number) => void)[] = [];
  reduced = false;
  now = 0;
  readonly view = { x: 400, y: 300 };

  constructor(
    readonly base: Point = { x: 800, y: 600 },
    laid: { zoom: number; scroll: Point } = { zoom: 2, scroll: { x: 300, y: 200 } },
  ) {
    this.zoom = laid.zoom;
    this.scroll = laid.scroll;
  }

  readonly host: GlideHost = {
    frame: () => this.frame(),
    show: (transform) => {
      this.transform = transform;
    },
    commit: (zoom) => this.commits.push(zoom),
    scrollTo: (start) => {
      this.scroll = { x: this.clampScroll(-start.x, 'x'), y: this.clampScroll(-start.y, 'y') };
    },
    reducedMotion: () => this.reduced,
    requestFrame: (callback) => this.frames.push(callback),
    cancelFrame: () => {
      this.frames = [];
    },
    onGoal: (zoom) => this.goals.push(zoom),
  };

  frame(): SpreadFrame {
    return {
      view: this.view,
      base: this.base,
      zoom: this.zoom,
      start: { x: clampStart(-this.scroll.x, this.view.x, this.base.x * this.zoom), y: clampStart(-this.scroll.y, this.view.y, this.base.y * this.zoom) },
    };
  }

  /** Where the content point `at` (in content pixels at zoom 1) is on the screen, transform and all. */
  screenOf(at: Point): Point {
    const { start } = this.frame();
    const t = this.transform ?? { x: 0, y: 0, scale: 1 };
    return { x: start.x + t.x + t.scale * this.zoom * at.x, y: start.y + t.y + t.scale * this.zoom * at.y };
  }

  /** The content point under the screen point `at`. */
  contentAt(at: Point): Point {
    const { start } = this.frame();
    const t = this.transform ?? { x: 0, y: 0, scale: 1 };
    return { x: (at.x - start.x - t.x) / (t.scale * this.zoom), y: (at.y - start.y - t.y) / (t.scale * this.zoom) };
  }

  runFrames(count: number, ms = 16): void {
    for (let frame = 0; frame < count && this.frames.length > 0; frame++) {
      const due = this.frames;
      this.frames = [];
      this.now += ms;
      for (const callback of due) callback(this.now);
    }
  }

  /** The browser lays the spread out at the committed zoom; the scroll stays as far as it can. */
  layOut(glide: SpreadGlide, zoom: number): void {
    const before = this.frame();
    this.zoom = zoom;
    this.scroll = { x: this.clampScroll(this.scroll.x, 'x'), y: this.clampScroll(this.scroll.y, 'y') };
    glide.laidOut(before);
  }

  private clampScroll(value: number, axis: 'x' | 'y'): number {
    return Math.min(Math.max(0, this.base[axis] * this.zoom - this.view[axis]), Math.max(0, value));
  }
}

function expectNear(a: Point, b: Point): void {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
}

function expectWithinPixel(a: Point, b: Point): void {
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
}

describe('the spread\'s zoom glide', () => {
  it('keeps the point under the pointer still on every frame and through the commit', () => {
    const fake = new FakeView();
    const glide = new SpreadGlide(fake.host);
    const pointer = { x: 120, y: 90 };
    const under = fake.contentAt(pointer);
    glide.zoomBy(0.5, pointer);
    glide.zoomBy(0.5, pointer);
    for (let frame = 0; frame < 40 && fake.commits.length === 0; frame++) {
      fake.runFrames(1);
      expectNear(fake.screenOf(under), pointer);
    }
    expect(fake.commits).toHaveLength(1);
    expect(fake.commits[0]).toBeCloseTo(4);
    fake.layOut(glide, fake.commits[0] ?? 0);
    expect(fake.transform).toBeNull();
    expectNear(fake.screenOf(under), pointer);
  });

  it('keeps the point under the pointer still from a spread narrower than its view, centred in it, to one wider', () => {
    // A spread at its fit leaves room on both sides, as one that fits by its height does.
    const fake = new FakeView({ x: 300, y: 300 }, { zoom: 1, scroll: { x: 0, y: 0 } });
    const glide = new SpreadGlide(fake.host);
    const pointer = { x: 150, y: 120 };
    const under = fake.contentAt(pointer);
    expect(fake.screenOf({ x: 0, y: 0 }).x).toBe(50);
    glide.zoomBy(0.5, pointer);
    glide.zoomBy(0.5, pointer);
    for (let frame = 0; frame < 40 && fake.commits.length === 0; frame++) {
      fake.runFrames(1);
      expectWithinPixel(fake.screenOf(under), pointer);
    }
    expect(fake.commits).toHaveLength(1);
    fake.layOut(glide, fake.commits[0] ?? 0);
    expect(fake.transform).toBeNull();
    expectWithinPixel(fake.screenOf(under), pointer);
  });

  it('centres a spread again that a zoom leaves narrower than its view', () => {
    const fake = new FakeView({ x: 300, y: 300 }, { zoom: 1, scroll: { x: 0, y: 0 } });
    const glide = new SpreadGlide(fake.host);
    glide.zoomBy(0.1, { x: 60, y: 150 });
    fake.runFrames(100);
    fake.layOut(glide, fake.commits[0] ?? 0);
    expect(fake.transform).toBeNull();
    expect(fake.screenOf({ x: 0, y: 0 }).x).toBeCloseTo((400 - 300 * 2 ** 0.1) / 2, 6);
  });

  it('scales the laid out pages while it glides and lays the zoom out only once it is there', () => {
    const fake = new FakeView();
    const glide = new SpreadGlide(fake.host);
    glide.zoomBy(1, { x: 200, y: 150 });
    fake.runFrames(1);
    expect(fake.commits).toEqual([]);
    expect(fake.transform?.scale).toBeGreaterThan(1);
    expect(fake.transform?.scale).toBeLessThan(2);
    fake.runFrames(100);
    expect(fake.commits).toEqual([4]);
    expect(fake.frames).toEqual([]);
  });

  it('glides to a zoom laid out without it (a zoom button) from what it showed, around the middle', () => {
    const fake = new FakeView();
    const glide = new SpreadGlide(fake.host);
    const middle = { x: 200, y: 150 };
    const under = fake.contentAt(middle);
    fake.layOut(glide, 2.5);
    expectNear(fake.screenOf(under), middle);
    expect(fake.transform?.scale).toBeCloseTo(2 / 2.5);
    fake.runFrames(100);
    expect(fake.commits).toEqual([]);
    expect(fake.transform).toBeNull();
    expectNear(fake.screenOf(under), middle);
  });

  it('pans what it shows while it glides', () => {
    const fake = new FakeView();
    const glide = new SpreadGlide(fake.host);
    expect(glide.panBy(10, 0)).toBe(false);
    glide.zoomBy(0.5, { x: 200, y: 150 });
    fake.runFrames(1);
    const before = fake.screenOf({ x: 300, y: 200 });
    expect(glide.panBy(10, 5)).toBe(true);
    expectNear(fake.screenOf({ x: 300, y: 200 }), { x: before.x - 10, y: before.y - 5 });
  });

  it('jumps to the zoom with no glide under reduced motion', () => {
    const fake = new FakeView();
    fake.reduced = true;
    const glide = new SpreadGlide(fake.host);
    const pointer = { x: 50, y: 60 };
    const under = fake.contentAt(pointer);
    glide.zoomBy(-0.5, pointer);
    expect(fake.frames).toEqual([]);
    expect(fake.commits).toHaveLength(1);
    fake.layOut(glide, fake.commits[0] ?? 0);
    expectNear(fake.screenOf(under), pointer);
  });

  it('reports the target zoom on glide start and null on reset', () => {
    const fake = new FakeView();
    const glide = new SpreadGlide(fake.host);
    glide.zoomBy(0.5, { x: 200, y: 150 });
    expect(fake.goals).toHaveLength(1);
    expect(fake.goals[0]).toBeCloseTo(2 * Math.SQRT2);
    glide.reset();
    expect(fake.goals).toHaveLength(2);
    expect(fake.goals[1]).toBeNull();
  });
});
