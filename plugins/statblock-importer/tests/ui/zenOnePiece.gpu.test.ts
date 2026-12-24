import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { PageLayout } from '../../src/read/spreads';
import { deviceRatio, deviceShot, mouseAt, type DeviceShot, type Rgb } from '../support/devicePixels';
import { stage } from '../support/flightStage';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { bookPages } from './pageTurnScene';

/**
 * A book in Zen mode with its bars shown is one panel: along every edge and rounded corner of its box where a bar or the
 * side panel lies, each device pixel is that part's ground over what lies behind the panel, and nothing of the page
 * beneath, at every device pixel ratio, on one page and on two. Dragged fast, its bars and its pages move as one: in
 * every frame the pages' edge stands where the bars' does. The pages are drawn red and the map behind is plain green
 * (in the drag the bars blue), so a trace of one in another is plain to see.
 */

const MAP: Rgb = [0, 160, 0];
const PAPER = '#ff0000';
const RATIOS = [1, 1.25, 1.5, 2] as const;
const VIEW = { width: 1280, height: 860 } as const;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
});

afterEach(async () => {
  await book?.unmount();
  book = null;
  document.body.replaceChildren();
  await deviceRatio(1, VIEW.width, VIEW.height);
  await page.viewport(VIEW.width, VIEW.height);
});

const settle = (ms = 500): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const colourOf = (element: Element): Rgb => {
  const [red = 0, green = 0, blue = 0] = getComputedStyle(element).backgroundColor.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  return [red, green, blue];
};

/** Whether `pixel` is a blend of the panel's parts and the map alone: each channel between theirs. */
function blendOf(pixel: Rgb, colours: readonly Rgb[], tolerance = 6): boolean {
  return pixel.every((channel, at) => {
    const values = colours.map((colour) => colour[at] ?? 0);
    return channel >= Math.min(...values) - tolerance && channel <= Math.max(...values) + tolerance;
  });
}

interface Region {
  readonly name: string;
  readonly box: DOMRect;
  readonly colour: Rgb;
}

/**
 * The device pixels within a pixel of the box's rounded outline whose inside, three device pixels in, is a bar or the
 * side panel, that are no blend of the panel's parts and the map: what of the pages shows round their edges and
 * corners. Where a page itself reaches the box's edge, the page is that edge, and its pixels are not asked.
 */
function tracesOfPage(shot: DeviceShot, shell: DOMRect, radius: number, parts: readonly Region[]): string[] {
  const origin = shot.device(0, 0);
  const unit = shot.device(1, 1);
  const css = (x: number, y: number): { x: number; y: number } => ({ x: (x - origin.x) / (unit.x - origin.x), y: (y - origin.y) / (unit.y - origin.y) });
  const [corner, end] = [shot.device(shell.left, shell.top), shot.device(shell.right, shell.bottom)];
  const inner = { left: corner.x + radius, top: corner.y + radius, right: end.x - radius, bottom: end.y - radius };
  const colours = [MAP, ...parts.map((part) => part.colour)];
  const found: string[] = [];
  for (let row = Math.floor(corner.y) - 2; row <= Math.ceil(end.y) + 1; row++) {
    for (let column = Math.floor(corner.x) - 2; column <= Math.ceil(end.x) + 1; column++) {
      const centre = { x: column + 0.5, y: row + 0.5 };
      const nearest = { x: Math.min(Math.max(centre.x, inner.left), inner.right), y: Math.min(Math.max(centre.y, inner.top), inner.bottom) };
      const [nx, ny] = [centre.x - nearest.x, centre.y - nearest.y];
      const length = Math.hypot(nx, ny);
      // Near the outline only: past the rounded corner's or the edge's radius by less than a pixel either way.
      if (length === 0 || Math.abs(length - radius) > 1) continue;
      const inside = css(centre.x - (nx / length) * 3, centre.y - (ny / length) * 3);
      // Not where the part's own end falls inside the pixel's row or column, against a page beyond it at the edge.
      const pixel = 1 / shot.ratio;
      const part = parts.find(({ box }) => inside.x >= box.left + pixel && inside.x <= box.right - pixel && inside.y >= box.top + pixel && inside.y <= box.bottom - pixel);
      if (!part) continue;
      const seen = shot.pixel(column, row);
      if (!blendOf(seen, colours)) found.push(`${part.name} ${column},${row} ${seen.join(' ')}`);
    }
  }
  return found;
}

describe('a book in Zen mode with its bars shown', () => {
  for (const ratio of RATIOS) {
    for (const [layout, at, name] of [['spread', 1, 'two pages'], ['single', 2, 'one page'], ['spread', 0, 'its first spread, its left half empty']] as [PageLayout, number, string][]) {
      it(`shows nothing of its pages round its bars and its side panel, ${name}, at ${ratio} device pixels to the pixel`, async () => {
        await deviceRatio(ratio, VIEW.width, VIEW.height);
        document.body.style.cssText = `margin: 0; background: rgb(${MAP.join(' ')})`;
        const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: at, layout, theme: 'dark', bookOnly: true, paper: PAPER });
        book = opened;
        // The shadows are the theme's: without them the panel's edge meets the map itself.
        opened.frame.parentElement?.closest<HTMLElement>('.asi-panel-layer')?.style.setProperty('--shadow-l', 'none');
        await settle();
        const shell = opened.host.querySelector('.asi-book-shell')!;
        const header = opened.host.querySelector('.asi-book-header')!;
        const bar = opened.host.querySelector('.asi-reader-bar')!;
        const side = opened.host.querySelector('.asi-reader-side');
        const parts: Region[] = [
          { name: 'top row', box: header.getBoundingClientRect(), colour: colourOf(header) },
          { name: 'bar', box: bar.getBoundingClientRect(), colour: colourOf(bar) },
          ...(side ? [{ name: 'side panel', box: side.getBoundingClientRect(), colour: colourOf(side) }] : []),
        ];
        const shot = await deviceShot();
        const radius = parseFloat(getComputedStyle(opened.frame).getPropertyValue('--atlas-panel-inner-radius')) * shot.ratio;
        const traces = tracesOfPage(shot, shell.getBoundingClientRect(), radius, parts);
        expect(traces.slice(0, 12), `${traces.length} pixels`).toEqual([]);
      });
    }
  }
});

/**
 * Where, in device pixels and parts of one, a part begins in `row` from `from` on, read off the one channel only it
 * has: the bars are drawn pure blue here and the pages pure red, so neither's edge is read off the other's.
 */
function edgeAt(shot: DeviceShot, row: number, from: number, channel: 0 | 2): number {
  for (let column = from; column < from + 200; column++) {
    const value = shot.pixel(column, row)[channel] ?? 0;
    if (value <= 2) continue;
    return column + 1 - Math.min(1, value / 255);
  }
  return Number.NaN;
}

describe('a book in Zen mode dragged fast', () => {
  it('moves its bars and its pages as one, its pages\' edge where the bars\' is in every frame', async () => {
    await page.viewport(1600, 1000);
    await deviceRatio(1.5, 1600, 1000);
    const at = stage({ x: 200, y: 120, width: 900, height: 620 }, false);
    const map = at.host.parentElement!;
    map.style.background = `rgb(${MAP.join(' ')})`;
    for (const child of [...map.children]) if (child !== at.host) (child as HTMLElement).style.display = 'none';
    document.body.style.setProperty('--shadow-l', 'none');
    document.body.style.setProperty('--background-primary', 'rgb(0 0 255)');
    at.layer.open(at.readerBook('book', at.covers.light, { layout: 'spread', page: 3, bitmaps: await bookPages(12, PAPER), bookOnly: true }));
    await settle(1500);
    const header = document.querySelector('.asi-book-header')!;
    const shell = document.querySelector('.asi-book-shell')!;
    const start = header.getBoundingClientRect();
    const [x, y] = [start.left + start.width / 2, start.top + start.height / 2];
    const offsets: number[] = [];
    const raw: string[] = [];
    const read = async (): Promise<void> => {
      const shot = await deviceShot();
      const box = shell.getBoundingClientRect();
      const bars = document.querySelector('.asi-reader-bar')!.getBoundingClientRect();
      const from = Math.floor(shot.device(box.left, 0).x) - 6;
      const headerEdge = edgeAt(shot, Math.round(shot.device(0, box.top + 30).y), from, 2);
      const pageEdge = edgeAt(shot, Math.round(shot.device(0, bars.bottom + 80).y), from, 0);
      offsets.push(Math.round((pageEdge - headerEdge) * 100) / 100);
      raw.push(`${headerEdge.toFixed(2)}/${pageEdge.toFixed(2)}`);
    };
    // The pointer over the panel shows its bars, faded in before the press.
    await mouseAt('mouseMoved', x, y, false);
    await settle(400);
    await read();
    await mouseAt('mousePressed', x, y, true);
    for (let step = 1; step <= 16; step++) {
      await mouseAt('mouseMoved', x + step * 9.37, y + step * 4.21, true);
      await new Promise((done) => requestAnimationFrame(done));
      await new Promise((done) => requestAnimationFrame(done));
      await read();
    }
    await mouseAt('mouseReleased', x + 16 * 9.37, y + 16 * 4.21, false);
    await settle(300);
    await read();
    // While it moves, the pages' edge keeps one place against the bars' in every frame, a fraction of a pixel included.
    const moving = offsets.slice(1, -1);
    expect(Math.max(...moving) - Math.min(...moving), JSON.stringify({ offsets, raw })).toBeLessThanOrEqual(0.05);
  });
});
