import { describe, expect, it } from 'vitest';
import { approachZoom, clampStart, MAX_PAGE_PIXELS, middleStart, pageRenderScale, wheelDoublings, wheelPixels, zoomedStart } from '../../src/ui/read/spreadZoom';

describe('zooming the spread with the wheel', () => {
  it('zooms in as the wheel turns away from the user, and out as it turns back', () => {
    expect(wheelDoublings(-200)).toBeCloseTo(1);
    expect(wheelDoublings(100)).toBeCloseTo(-0.5);
  });

  it('zooms no more than one doubling for one wheel event, however far it flicked', () => {
    expect(wheelDoublings(-5000)).toBe(1);
    expect(wheelDoublings(5000)).toBe(-1);
  });

  it('reads a wheel\'s lines and pages as pixels', () => {
    expect([wheelPixels(3, 0, 500), wheelPixels(3, 1, 500), wheelPixels(1, 2, 500)]).toEqual([3, 48, 500]);
  });
});

describe('the zoom\'s glide', () => {
  it('goes part of the way each frame and gets there', () => {
    let zoom = 1;
    const seen: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      zoom = approachZoom(zoom, 4, 16);
      seen.push(zoom);
    }
    expect(seen[0]).toBeGreaterThan(1);
    expect(seen[0]).toBeLessThan(4);
    expect(seen.every((value, index) => index === 0 || value >= (seen[index - 1] ?? 0))).toBe(true);
    expect(zoom).toBe(4);
  });

  it('is as far along after the same time however the frames fall, and jumps there with no time constant left', () => {
    const once = approachZoom(1, 8, 64);
    const fourTimes = [16, 16, 16, 16].reduce((zoom, ms) => approachZoom(zoom, 8, ms), 1);
    expect(fourTimes).toBeCloseTo(once, 9);
    expect(approachZoom(2, 1, Infinity)).toBe(1);
    expect(approachZoom(3, 3, 16)).toBe(3);
  });
});

describe('the point under the pointer while the spread zooms', () => {
  it('stays where it was on the screen', () => {
    // Content 1000 wide at zoom 1 in a view 400 wide, scrolled by 200: the pointer at 100 is over content 300.
    const start = zoomedStart(-200, 1, 2, 100, 400, 1000);
    expect(start).toBeCloseTo(-500);
    // At zoom 2 the content under the pointer is 600 of 2000 wide, the same share of it.
    expect((100 - start) / 2).toBeCloseTo(300);
  });

  it('stays put through any number of steps between the same two zooms', () => {
    let start = -200;
    let zoom = 1.5;
    for (const next of [1.7, 2.4, 3.1, 3.3]) {
      start = zoomedStart(start, zoom, next, 150, 400, 1000);
      zoom = next;
    }
    expect((150 - start) / zoom).toBeCloseTo((150 + 200) / 1.5);
  });

  it('centres content narrower than its view, and scrolls no further than the content reaches', () => {
    expect(clampStart(-80, 400, 300)).toBe(50);
    expect(clampStart(-900, 400, 1000)).toBe(-600);
    expect(clampStart(30, 400, 1000)).toBe(0);
    expect(zoomedStart(0, 2, 1, 390, 400, 300)).toBe(50);
  });

  it('keeps the middle of the view when the room changes', () => {
    // 1000 wide from -100 in 400: 300 of it (a share of 0.3) at the middle; 1200 wide in 600 puts 360 at 300.
    expect(middleStart(-100, 400, 1000, 600, 1200)).toBeCloseTo(-60);
  });
});

describe('the pages\' render scale', () => {
  it('follows the size on screen and the screen\'s pixels', () => {
    expect(pageRenderScale(1.5, 2, { width: 612, height: 792 })).toBe(3);
  });

  it('gives a page no more pixels than the cap however far it is zoomed', () => {
    const page = { width: 612, height: 792 };
    const scale = pageRenderScale(12, 2, page);
    expect(page.width * scale * page.height * scale).toBeLessThanOrEqual(MAX_PAGE_PIXELS * 1.05);
    expect(scale).toBeGreaterThan(3);
  });
});
