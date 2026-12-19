import { expect } from 'vitest';
import type { PageLayout } from '../../src/read/spreads';
import { LEAF_MS } from '../../src/ui/read/leafTurn';
import { box, panel as bookPanel, type Box } from '../support/bookOnlyPanel';
import { hugging } from '../support/hugPanel';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { mountSpread, type MountedSpread } from './pageTurnScene';

/** The view the browser tests of a turning leaf run in: the Atlas view the panels stand in fills it. */
export const VIEW = { width: 1280, height: 720 } as const;

export const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));

/** Every animation of the turn held at `share` of its length. */
export async function holdAt(share: number): Promise<void> {
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = LEAF_MS * share;
  }
  await frame();
  await frame();
}

const union = (boxes: DOMRect[]): Box => [Math.min(...boxes.map((each) => each.left)), Math.min(...boxes.map((each) => each.top)), Math.max(...boxes.map((each) => each.right)), Math.max(...boxes.map((each) => each.bottom))];

/** The leaf as drawn on screen: its strips and the faces they carry, each where it stands turned and seen in perspective. */
export function leafBox(): Box {
  const parts = [...document.querySelectorAll('.asi-page-turn__strip, .asi-page-turn__face')].map((part) => part.getBoundingClientRect());
  expect(parts.length).toBeGreaterThan(0);
  return union(parts);
}

/** The leaf's free edge as drawn: the faces of its outermost strip. */
export function freeEdgeBox(): Box {
  const strips = [...document.querySelectorAll('.asi-page-turn__strip')];
  const outermost = strips.find((strip) => !strip.querySelector('.asi-page-turn__strip'));
  const faces = [...(outermost?.querySelectorAll(':scope > .asi-page-turn__face') ?? [])].map((face) => face.getBoundingClientRect());
  expect(faces.length).toBeGreaterThan(0);
  return union(faces);
}

/** The box every page shown covers together. */
export function pagesOf(area: Element): Box {
  const boxes = [...area.querySelectorAll('.asi-book-page')].map((each) => box(each));
  return [Math.min(...boxes.map((each) => each[0])), Math.min(...boxes.map((each) => each[1])), Math.max(...boxes.map((each) => each[2])), Math.max(...boxes.map((each) => each[3]))];
}

/** The colours of the columns from `left` to `right` down the pages' height: what lies beside the pages. */
export async function beside(left: number, right: number, pages: Box): Promise<Rgb[]> {
  const pixel = await screenPixels();
  const colours: Rgb[] = [];
  for (let x = Math.max(0, Math.ceil(left)); x < right; x += 2) for (let y = Math.ceil(pages[1]); y < pages[3]; y += 3) colours.push(pixel(x, y));
  return colours;
}

export const changed = (now: Rgb[], before: Rgb[]): number => now.filter((colour, index) => !near(colour, before[index] ?? colour, 3)).length;

/**
 * Where the book stands: in Zen mode (the panel is its pages) with room all round, its pages near the view's top or
 * flush with its bottom right corner; a floating panel at the view's top; a floating panel with a tool on at its
 * bottom; or a panel over the whole view.
 */
export type TurnPlace = 'zen, ample room' | 'zen, near the top' | 'zen, in the corner' | 'floating, at the top' | 'floating with a tool on, at the bottom' | 'full';

export interface OpenBook {
  readonly area: Element;
  readonly frame: HTMLElement;
  readonly spread: MountedSpread;
}

const ZEN_AT: Record<string, (width: number, height: number) => [number, number]> = {
  'zen, ample room': () => [200, 100],
  'zen, near the top': () => [200, 10],
  'zen, in the corner': (width, height) => [VIEW.width - width, VIEW.height - height],
};

async function drawn(area: Element): Promise<void> {
  for (let tries = 0; tries < 100 && !area.querySelector('canvas[data-drawn]'); tries++) await new Promise((done) => setTimeout(done, 20));
}

/** A book open at `at` in `place`, its real spread drawn. */
export async function openBook(place: TurnPlace, layout: PageLayout, at: number): Promise<OpenBook> {
  const zen = ZEN_AT[place];
  if (zen) {
    const { parts, spread } = await hugging(layout, 520, at);
    const [left, top] = zen(parts.frame.offsetWidth, parts.frame.offsetHeight);
    Object.assign(parts.frame.style, { left: `${left}px`, top: `${top}px` });
    await frame();
    return { area: parts.area, frame: parts.frame, spread };
  }
  if (place === 'floating with a tool on, at the bottom') return toolBook(layout, at);
  const parts = bookPanel({ width: 1000, height: 560, side: false, bookOnly: false, idle: false });
  if (place === 'full') {
    parts.frame.removeAttribute('style');
    for (const [element, name] of [[parts.frame, 'data-mode'], [parts.frame, 'data-place'], [parts.host, 'data-atlas-panel']] as const) element.setAttribute(name, 'full');
    parts.host.querySelector('.asi-book-shell')?.setAttribute('data-panel', 'full');
  } else {
    Object.assign(parts.frame.style, { left: '140px', top: '0px' });
  }
  parts.area.replaceChildren();
  const spread = await mountSpread(parts.area, { layout, page: at, pageCount: 12 });
  await drawn(parts.area);
  return { area: parts.area, frame: parts.frame, spread };
}

/** A floating panel with the token tool on, as the book's shell lays it out: the top row, the reader's bar, the tool's list where the side panel stands, and the spread. */
async function toolBook(layout: PageLayout, at: number): Promise<OpenBook> {
  const parts = bookPanel({ width: 1100, height: 600, side: true, bookOnly: false, idle: false });
  Object.assign(parts.frame.style, { left: '60px', top: `${VIEW.height - 600}px` });
  parts.host.querySelector('.asi-book-shell')?.setAttribute('data-tool', 'tokens');
  parts.side?.classList.add('asi-token-side');
  parts.area.replaceChildren();
  const spread = await mountSpread(parts.area, { layout, page: at, pageCount: 12 });
  await drawn(parts.area);
  return { area: parts.area, frame: parts.frame, spread };
}
