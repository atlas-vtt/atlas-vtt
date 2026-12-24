// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitInside } from '../../src/panels/flight/flightPath';
import { STANDARD_CHROME } from '../../src/panels/flight/flightPlaces';
import type { Rect } from '../../src/panels/panelGeometry';
import { fakeAnimations, type Played } from '../support/fakeAnimations';
import { atlasView, button, layersOver, page, settle, workspaceOf } from './panelHarness';

/** A cover 320 by 414 pixels, which jsdom never decodes itself. */
const COVER = 'app://covers/book.png';
const RATIO = 320 / 414;
const CARD: Rect = { x: 100, y: 200, width: 150, height: 194 };
/** Where the stash card stands once laid out, which jsdom never does. */
const HEAP: Rect = { x: 8, y: 860, width: 84, height: 117.6 };
/** The panel's first box in a view of 1600 by 1000 (`firstRect`). */
const FIRST: Rect = { x: 320, y: 100, width: 960, height: 800 };

let played: Played;
let decodes = true;
let reduced = false;

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  played = fakeAnimations();
  decodes = true;
  reduced = false;
  vi.stubGlobal('activeDocument', document);
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: () => (decodes ? Promise.resolve() : Promise.reject(new Error('no picture'))) });
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(320);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(414);
  vi.spyOn(window, 'matchMedia').mockImplementation((media: string) => ({ matches: reduced && media.includes('reduce'), media, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }) as unknown as MediaQueryList);
  const zero = DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.matches('.asi-stash__card') ? DOMRect.fromRect(HEAP) : zero;
  });
});

afterEach(() => {
  played.restore();
  Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  MotionGlobalConfig.skipAnimations = false;
  document.body.replaceChildren();
});

/** A view with the importer's layers over it, and a book with a cover to show there. */
async function view(options: Parameters<typeof page>[0] = {}) {
  const { app } = workspaceOf('floating');
  const { stand } = await atlasView();
  const layers = layersOver(app, stand);
  const shown = page({ cover: () => COVER, ...options });
  return { layers, shown, frame: (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')! };
}

const face = (): HTMLElement | null => document.querySelector('.asi-flight');

/** Where a keyframe of the face lays it, the face laid out at `size`. */
function placeOf(frame: Keyframe, size: { width: number; height: number }): Rect {
  const [tx, ty] = String(frame.translate).split(' ').map(parseFloat) as [number, number];
  const [sx, sy] = String(frame.scale).split(' ').map(parseFloat) as [number, number];
  const [width, height] = [size.width * sx, size.height * sy];
  return { x: tx + (size.width - width) / 2, y: ty + (size.height - height) / 2, width, height };
}

function expectOn(actual: Rect, expected: Rect): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(actual[key], key).toBeCloseTo(expected[key], 1);
}

/** The face's flight: where its first and last keyframes lay it. */
function flown(): { from: Rect; to: Rect } {
  const element = face()!;
  const size = { width: parseFloat(element.style.width), height: parseFloat(element.style.height) };
  // The face's motion, not a clock timed on it (the hand-over's, `coverHandover.ts`), which plays no keyframes.
  const moving = played.running('.asi-flight').find((animation) => animation.keyframes);
  return { from: placeOf(moving!.keyframes[0]!, size), to: placeOf(moving!.keyframes.at(-1)!, size) };
}

describe('a book opened from a card on Atlas\'s Books tab', () => {
  it('flies from the card given onto the pages under the panel\'s bars, then gives way to the page, and leaves nothing', async () => {
    const { layers, frame } = await view();
    await act(() => layers.open(page({ cover: () => COVER }).panel, CARD));
    // The page mounts once the flight's first frame is drawn.
    await settle();
    const { from, to } = flown();
    expectOn(from, CARD);
    expectOn(to, fitInside({ ...FIRST, y: FIRST.y + STANDARD_CHROME, height: FIRST.height - STANDARD_CHROME }, RATIO));
    expect(played.running('.asi-panel')).toHaveLength(1);
    expect(frame).toBeTruthy();
    await act(() => played.finish('.asi-flight'));
    expect(face()).not.toBeNull();
    await act(() => played.finish('.asi-flight'));
    expect(face()).toBeNull();
    expect(document.querySelector('.asi-panel')!.getAttribute('data-place')).toBe('floating');
  });

  it('ends on the panel\'s whole box where the panel keeps its page\'s shape', async () => {
    const shape = { ratio: RATIO, gap: 0 };
    const { layers, shown, frame } = await view({ mount: (_host, panel) => { panel.setShape(shape); return () => undefined; } });
    await act(() => layers.open(shown.panel, CARD));
    await settle();
    const box = frame().style;
    expectOn(flown().to, { x: parseFloat(box.left), y: parseFloat(box.top), width: parseFloat(box.width), height: parseFloat(box.height) });
  });

  it('comes in as today without a card, where motion is reduced, and where its cover cannot be drawn', async () => {
    const cases: [() => void, Rect | null][] = [[() => undefined, null], [() => { reduced = true; }, CARD], [() => { decodes = false; }, CARD]];
    for (const [index, [setup, from]] of cases.entries()) {
      [reduced, decodes] = [false, true];
      setup();
      const { layers, shown } = await view({ key: `book:${index}` });
      await act(() => layers.open(shown.panel, from));
      expect(face()).toBeNull();
      expect(played.running('.asi-panel')).toHaveLength(0);
      layers.release();
    }
  });
});

describe('a book minimized', () => {
  it('flies onto the heap, its card hidden until it lands and shown as it does, and nothing is left', async () => {
    const { layers, shown, frame } = await view();
    await act(() => layers.open(shown.panel));
    await settle();
    act(() => button(frame(), 'Stash (M)').click());
    const card = document.querySelector<HTMLElement>('.asi-stash__card')!;
    expect(card.hasAttribute('data-landing')).toBe(true);
    expectOn(flown().to, HEAP);
    await act(() => played.finish('.asi-flight'));
    expect(card.hasAttribute('data-landing')).toBe(false);
    expect(face()).toBeNull();
    expect(played.running('.asi-panel')).toHaveLength(0);
  });

  it('does not fly while its page holds it busy, and stays where it is', async () => {
    const { layers, shown, frame } = await view();
    await act(() => layers.open(shown.panel));
    act(() => { shown.handle()!.hold(); });
    act(() => button(frame(), 'Stash (M)').click());
    expect(face()).toBeNull();
    expect(shown.handle()!.place).toBe('floating');
  });
});

describe('a flight interrupted', () => {
  it('goes on from where its face is, and leaves nothing once it ends, its panel closes or the importer goes', async () => {
    const { layers, shown } = await view();
    await act(() => layers.open(shown.panel, CARD));
    await settle();
    const [opening] = played.running('.asi-flight');
    opening!.currentTime = opening!.duration * 0.4;
    act(() => shown.handle()!.stash());
    expect(document.querySelectorAll('.asi-flight')).toHaveLength(1);
    const back = flown();
    expect(back.from.x).toBeGreaterThan(CARD.x);
    expectOn(back.to, HEAP);
    act(() => shown.handle()!.show());
    expect(document.querySelectorAll('.asi-flight')).toHaveLength(1);
    act(() => shown.handle()!.close());
    await act(() => played.finish('.asi-flight'));
    expect(face()).toBeNull();

    const again = page({ key: 'book:2', cover: () => COVER });
    await act(() => layers.open(again.panel, CARD));
    expect(face()).not.toBeNull();
    act(() => layers.release());
    expect(face()).toBeNull();
  });
});
