import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PageBitmap } from '../../src/worker/protocol';
import { stage } from '../support/flightStage';
import { RECT, VIEW } from '../support/openWatch';
import { bookPages } from './pageTurnScene';

/**
 * A book's pages arriving after its panel shows, as a large book's do on its first open after a restart, where its
 * cover is not decoded in time to fly: each page is paper until it is drawn, in a dark theme too, and its picture
 * comes in over a fade, never from one frame to the next.
 */

let pages: PageBitmap[] = [];

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
  pages = await bookPages(12);
});

afterEach(() => document.body.replaceChildren());

const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
const grey = (colour: string): number => {
  const [r = 0, g = 0, b = 0] = colour.match(/[\d.]+/g)?.map(Number) ?? [];
  return (r + g + b) / 765;
};

describe('a book opened before its pages are drawn', () => {
  for (const layout of ['spread', 'single'] as const) {
    it(`shows each page as paper, then its picture over a fade, ${layout === 'spread' ? 'two pages' : 'one page'}`, async () => {
      const at = stage(RECT, false);
      at.layer.open(at.readerBook('light', at.covers.light, { layout, page: 5, bitmaps: pages, readyAfter: 500 }));
      const grounds: number[] = [];
      const steps: string[] = [];
      const last = new Map<Element, number>();
      let drawn = 0;
      for (let at = 0; at < 120; at++) {
        await frame();
        for (const each of document.querySelectorAll('.asi-panel .asi-book-page')) {
          const canvas = each.querySelector('canvas');
          if (!canvas) continue;
          const opacity = Number(getComputedStyle(canvas).opacity);
          if (!canvas.hasAttribute('data-drawn')) grounds.push(grey(getComputedStyle(each).backgroundColor));
          const before = last.get(canvas) ?? 0;
          if (before < 0.05 && opacity > 0.95) steps.push(`${at}: ${before} → ${opacity}`);
          if (opacity > 0.05 && opacity < 0.95) drawn++;
          last.set(canvas, opacity);
        }
        if ([...last.values()].length > 0 && [...last.values()].every((opacity) => opacity >= 1)) break;
      }
      expect(grounds.length, 'frames read before the pages were drawn').toBeGreaterThan(3);
      expect(Math.min(...grounds), 'a page not drawn yet is paper').toBeGreaterThan(0.9);
      expect(steps, 'a picture coming in from one frame to the next').toEqual([]);
      expect(drawn, 'frames of a picture fading in').toBeGreaterThan(2);
    });
  }
});

describe('a book whose page is drawn while it flies in', () => {
  it('shows the page whole under its cover as the cover gives way to it', async () => {
    const at = stage(RECT, false);
    await at.pictures.decode(at.covers.light, document);
    at.layer.open(at.readerBook('light', at.covers.light, { layout: 'single', page: 5, bitmaps: pages, readyAfter: 700 }), { x: 80, y: 700, width: 120, height: 155 });
    const under: number[] = [];
    for (let tick = 0; tick < 240; tick++) {
      await frame();
      const flight = document.querySelector('.asi-flight');
      if (!flight && tick > 10) break;
      // The cover gives way as its look fades over the flight's paper, which then fades too (`FlightView.giveWay`).
      const face = flight ? Math.min(...[flight, ...flight.querySelectorAll('.asi-flight__look[data-end=to]')].map((part) => Number(getComputedStyle(part).opacity))) : 1;
      const canvas = document.querySelector<HTMLCanvasElement>('.asi-panel .asi-book-page__canvas[data-drawn]');
      if (flight && canvas && face < 0.99) under.push(Number(getComputedStyle(canvas).opacity));
    }
    expect(under.length, 'frames of the cover giving way to the page').toBeGreaterThan(2);
    expect(Math.min(...under), 'the page under the cover giving way to it').toBeGreaterThan(0.99);
  });
});
