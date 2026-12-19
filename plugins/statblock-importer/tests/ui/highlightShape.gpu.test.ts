import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/geometry/rect';
import type { HighlightColor } from '../../src/read/readerTypes';
import { box } from '../support/bookOnlyPanel';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';
import { pageHighlightShapes } from '../../src/read/pageHighlightShapes';
import { highlightColours, paintHighlights } from '../../src/ui/read/paintHighlights';

/**
 * A highlight over six lines of a drawn page, the last ending mid-line, as the reader draws it: one shape with room
 * around its text, no seam where its lines meet, its four outer corners rounded, the step where its last line ends
 * rounded the other way, a press taken by the shape alone, and deeper under the pointer and pressed. In both themes, at
 * two zooms.
 */

/** Its line boxes in page points, as a PDF's often lie: each a little taller than the lines' pitch, so two overlap. */
const LINES: readonly Rect[] = Array.from({ length: 6 }, (_, line): Rect => [52, 131.5 + 15 * line, line === 5 ? 150 : 276, 147 + 15 * line]);
/** Where its last line meets the one above, halfway between their boxes; the step's inner corner. */
const STEP: readonly [number, number] = [150, (147 + 15 * 4 + 131.5 + 15 * 5) / 2];
/** A quarter of a line's height after the lines meet halfway (15 points). */
const RADIUS = 3.75;
/** The room around the text: a quarter of a line's box (15.5 points) at its sides, an eighth above and below it. */
const SIDE = 3.875;
const END = 1.9375;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const light = ([red, green, blue]: Rgb): number => 0.3 * red + 0.59 * green + 0.11 * blue;

/** The book open at its fifth page on one page, highlighted as `LINES` in `color`, zoomed in `zooms` steps. */
async function highlighted(theme: Theme, zooms: number, color: HighlightColor = 'blue'): Promise<{ opened: ToolBook; sheet: HTMLElement }> {
  const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single', theme });
  book = opened;
  act(() => opened.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 4, rects: LINES, text: 'The gate stands open', color, createdAt: 1 } }));
  for (let step = 0; step < zooms; step++) act(() => opened.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`)?.click());
  await settle(700);
  const sheet = opened.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]');
  if (!sheet) throw new Error('no page');
  sheet.scrollIntoView({ block: 'start', inline: 'start' });
  await settle(200);
  return { opened, sheet };
}

/** Where a point of the page (page points) is on screen. */
function onScreen(sheet: HTMLElement, x: number, y: number): [number, number] {
  const [left, top, right, bottom] = box(sheet);
  return [left + (x / PAGE.width) * (right - left), top + (y / PAGE.height) * (bottom - top)];
}

describe('a highlight over several lines', () => {
  for (const theme of ['dark', 'light'] as const) {
    // Zoomed in far enough that a corner's arc takes off more than a pixel: fitted, a radius cuts under one.
    for (const zooms of [2, 4]) {
      it(`is one shape with room around its text: no seam, its corners round, its step round the other way, ${theme}, zoomed ${zooms} steps`, async () => {
        const { sheet } = await highlighted(theme, zooms);
        const scale = (box(sheet)[2] - box(sheet)[0]) / PAGE.width;
        const pixel = await screenPixels();
        const at = (x: number, y: number, dx = 0, dy = 0): Rgb => {
          const [sx, sy] = onScreen(sheet, x, y);
          return pixel(Math.floor(sx + dx), Math.floor(sy + dy));
        };
        // Left of the text, inside the shape, every pixel row from below its top corners to above its bottom ones.
        const [, top] = onScreen(sheet, 53.5, (LINES[0]?.[1] ?? 0) + RADIUS + 1);
        const [, bottom] = onScreen(sheet, 53.5, (LINES.at(-1)?.[3] ?? 0) - RADIUS - 1);
        const [column] = onScreen(sheet, 53.5, 0);
        const rows: number[] = [];
        for (let y = Math.ceil(top); y < bottom; y++) rows.push(light(pixel(Math.floor(column), y)));
        const seams = rows.filter((value, row) => row >= 2 && row < rows.length - 2 && Math.abs(value - (rows[row - 2] ?? value)) > 6 && Math.abs(value - (rows[row + 2] ?? value)) > 6).length;
        const paper = at(30, 160);
        const fill = at(53.5, 160);
        const nearer = (sample: Rgb): 'paper' | 'highlight' => (distance(sample, paper) < distance(sample, fill) ? 'paper' : 'highlight');
        const [x0, y0, x1] = LINES[0] ?? [0, 0, 0, 0];
        const last = LINES.at(-1) ?? [0, 0, 0, 0];
        const lastMiddle = (last[1] + last[3]) / 2;
        // The room, beside the text's box: within it the shape, past it two pixels the paper. Left, right, above, below,
        // and beside the last line where it ends mid-line.
        const room = [
          [nearer(at(x0 - SIDE / 2, 175)), nearer(at(x0 - SIDE, 175, -2))],
          [nearer(at(x1 + SIDE / 2, 175)), nearer(at(x1 + SIDE, 175, 2))],
          [nearer(at(200, y0 - END / 2)), nearer(at(200, y0 - END, 0, -2))],
          [nearer(at(100, last[3] + END / 2)), nearer(at(100, last[3] + END, 0, 2))],
          [nearer(at(last[2] + SIDE / 2, lastMiddle)), nearer(at(last[2] + SIDE, lastMiddle, 2))],
        ];
        // Half a pixel in from each outer corner: paper where a corner is rounded, highlight where it is square.
        const corners = [nearer(at(x0 - SIDE, y0 - END, 0.5, 0.5)), nearer(at(x1 + SIDE, y0 - END, -0.5, 0.5)), nearer(at(last[2] + SIDE, last[3] + END, -0.5, -0.5)), nearer(at(x0 - SIDE, last[3] + END, 0.5, -0.5))];
        // Half a pixel into the notch past the step: highlight where it is rounded inward, paper where it is square.
        const notch = nearer(at(STEP[0] + SIDE, STEP[1], 0.5, 0.5));
        expect([seams, room, corners, notch, scale > 0]).toEqual([0, Array.from({ length: 5 }, () => ['highlight', 'paper']), ['paper', 'paper', 'paper', 'paper'], 'highlight', true]);
      });
    }
  }

  it('opens its popover for a press inside it or in its room, and not for a press in a corner its arc took off or in the notch past its step', async () => {
    // Fitted: zoomed in, a press beside the text pans the page instead.
    const { opened, sheet } = await highlighted('dark', 0);
    const [left, top] = box(sheet);
    const press = async (x: number, y: number): Promise<boolean> => {
      const [sx, sy] = onScreen(sheet, x, y);
      await userEvent.click(sheet, { position: { x: sx - left, y: sy - top } });
      await settle(200);
      const open = opened.host.querySelector('.asi-reader-popover') !== null;
      if (open) await userEvent.keyboard('{Escape}');
      await settle(200);
      return open;
    };
    const corner = await press(52 - SIDE + 0.4, 131.5 - END + 0.4);
    const notch = await press(STEP[0] + SIDE + RADIUS * 0.85, STEP[1] + RADIUS * 0.85);
    const room = await press(52 - SIDE / 2, 160);
    const inside = await press(100, 160);
    expect([corner, notch, room, inside]).toEqual([false, false, true, true]);
  });

  it('paints from data alone into a picture of the page, as a turning leaf\'s face takes it: the same shape in the page\'s colour', async () => {
    const { sheet } = await highlighted('light', 0, 'yellow');
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [PAGE.width * 4, PAGE.height * 4];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const colours = highlightColours(sheet);
    paintHighlights(context, pageHighlightShapes([{ id: 'h1', page: 4, rects: LINES, text: '', color: 'yellow', createdAt: 1 }]), 4, colours);
    const at = (x: number, y: number): number[] => [...context.getImageData(Math.floor(x * 4), Math.floor(y * 4), 1, 1).data.slice(0, 3)];
    // Inside and in its room: the paper multiplied by the colour at its cover; in the corner its arc took off and past
    // the step: paper.
    const covered = [255, 230, 146];
    expect([colours.yellow, at(100, 160), at(52 - SIDE / 2, 160), at(52 - SIDE + 0.1, 131.5 - END + 0.1), at(STEP[0] + SIDE + RADIUS * 0.85, STEP[1] + RADIUS * 0.85), at(STEP[0] + SIDE + 0.1, STEP[1] + 0.1)]).toEqual(['#ffd54a', covered, covered, [255, 255, 255], [255, 255, 255], covered]);
  });
});
