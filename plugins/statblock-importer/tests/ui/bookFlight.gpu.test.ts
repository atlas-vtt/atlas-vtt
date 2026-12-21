import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { poseAt, type FacePose } from '../../src/panels/flight/flightPath';
import { STANDARD_CHROME } from '../../src/panels/flight/flightPlaces';
import { panel } from '../support/bookOnlyPanel';
import type { Rect } from '../../src/panels/panelGeometry';
import { face, flightMs, holdAt, nextFrame, pageMounted, stage } from '../support/flightStage';

/**
 * A book's three flights in a browser, the real panel layer and the importer's stylesheet: held at moments of the way,
 * the cover stands where its path says, what it flies to is not drawn twice, and nothing of it is left once it lands.
 * Their frame gaps, unheld, are headless Chromium's: a proxy, not the app.
 */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const boxOf = (element: Element): Rect => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left, y: top, width, height };
};
/** The box a pose takes on screen, turned. */
function turnedBox(pose: FacePose): Rect {
  const turn = (pose.rotate * Math.PI) / 180;
  const width = pose.width * Math.abs(Math.cos(turn)) + pose.height * Math.abs(Math.sin(turn));
  const height = pose.width * Math.abs(Math.sin(turn)) + pose.height * Math.abs(Math.cos(turn));
  return { x: pose.x - width / 2, y: pose.y - height / 2, width, height };
}
const expectNear = (actual: Rect, expected: Rect, within: number, said: string): void => {
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(actual[key] - expected[key]), `${said} ${key}: ${JSON.stringify({ actual, expected })}`).toBeLessThanOrEqual(within);
};
const resume = (): void => document.getAnimations().forEach((animation) => animation.play());

/** The largest gap between two frames from now for `ms`. */
async function largestGap(ms: number): Promise<number> {
  const times: number[] = [];
  const end = performance.now() + ms;
  while (performance.now() < end) times.push(await nextFrame());
  return Math.max(...times.slice(1).map((time, index) => time - times[index]!));
}

/** Where the face stands at the start, the middle and the end of the flight just begun, held there. */
function heldPoses(): { start: Rect; middle: Rect; end: Rect; ms: number } {
  const ms = flightMs();
  const at = (share: number): Rect => {
    holdAt(share * ms);
    return boxOf(face()!);
  };
  return { start: at(0), end: at(1 - 1e-9), middle: at(0.5), ms };
}

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

it('aims a book whose page is not there yet under the bars the standard view lays over its pages', () => {
  const parts = panel({ width: 1000, height: 700, side: false, bookOnly: false, idle: false });
  const chrome = parts.area.getBoundingClientRect().top - parts.host.getBoundingClientRect().top;
  expect(Math.abs(chrome - STANDARD_CHROME), `the bars take ${chrome} px`).toBeLessThanOrEqual(2);
});

describe('a book opened from Atlas\'s Books tab', () => {
  it('lifts off the card it was pressed on, follows its path, lands on the panel\'s pages and leaves nothing behind', async () => {
    const at = stage({ x: 620, y: 90, width: 800, height: 820 });
    await at.pictures.decode(at.covers.light, document);
    const from = boxOf(at.cards[1]!);
    at.layer.open(at.book('light', at.covers.light), from);
    const held = heldPoses();
    expectNear(held.start, from, 0.5, 'start');
    expectNear(held.middle, turnedBox(poseAt({ from: { rect: from, corner: 0, framed: false }, to: { rect: held.end, corner: 0, framed: false } }, 0.5)), 1, 'middle');
    resume();
    // Its page, mounted once the flight's first frame is drawn, is laid out on its way, and the flight turns toward it.
    await pageMounted();
    holdAt(flightMs() * (1 - 1e-9));
    const landing = boxOf(face()!);
    resume();
    await wait(1200);
    expect(face()).toBeNull();
    expectNear(boxOf(document.querySelector('.asi-book-page')!), landing, 1, 'the page under where it landed');
    expect(document.querySelector('.asi-panel')!.getAnimations().filter((each) => each.playState !== 'finished')).toEqual([]);
  });

  it('ends on the whole panel in book only', async () => {
    const at = stage({ x: 640, y: 70, width: 700, height: 860 });
    await at.pictures.decode(at.covers.dark, document);
    at.layer.open(at.book('dark', at.covers.dark, { bookOnly: true }), boxOf(at.cards[2]!));
    await wait(1200);
    expect(face()).toBeNull();
    const panel = boxOf(document.querySelector('.asi-panel')!);
    expectNear(boxOf(document.querySelector('.asi-book-page')!), panel, 1, 'the page fills the panel');
  });

  it('moves at a steady frame rate on its way', async () => {
    const at = stage({ x: 620, y: 90, width: 800, height: 820 });
    await at.pictures.decode(at.covers.light, document);
    at.layer.open(at.book('light', at.covers.light), boxOf(at.cards[1]!));
    const gap = await largestGap(flightMs());
    expect(gap, 'the largest gap between two frames, in ms').toBeLessThan(100);
  });
});

describe('a book minimized and restored', () => {
  /** A book open over a heap of another book, or alone. */
  async function stashedBook(alone = false): Promise<{ handle: ReturnType<ReturnType<typeof stage>['layer']['open']>; card: () => HTMLElement | null }> {
    const at = stage({ x: 560, y: 90, width: 800, height: 820 }, false);
    await at.pictures.decode(at.covers.light, document);
    await at.pictures.decode(at.covers.dark, document);
    if (!alone) {
      at.layer.open(at.book('dark', at.covers.dark)).stash();
      await wait(900);
    }
    const handle = at.layer.open(at.book('light', at.covers.light));
    await wait(600);
    return { handle, card: () => document.querySelector<HTMLElement>('.asi-stash__face[aria-label="light"]')?.parentElement ?? null };
  }

  it('lands as the heap\'s front book, its card hidden until it lands and shown as it does, nothing left', async () => {
    const { handle, card } = await stashedBook();
    handle.stash();
    const held = heldPoses();
    expect(getComputedStyle(card()!).visibility).toBe('hidden');
    resume();
    const gap = await largestGap(held.ms + 50);
    await wait(100);
    expect(face()).toBeNull();
    expect(getComputedStyle(card()!).visibility).toBe('visible');
    expectNear(boxOf(card()!), held.end, 1, 'the card where the face landed');
    expect(gap, 'the largest gap between two frames, in ms').toBeLessThan(100);
  });

  it('lifts off the heap where its card lay, the card and the heap gone at once', async () => {
    const { handle, card } = await stashedBook(true);
    handle.stash();
    await wait(900);
    const lay = boxOf(card()!);
    document.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click();
    await nextFrame();
    // The stash leaving with it is not drawn from the first frame the face is: never the book twice.
    const left = card()?.closest('.asi-stash');
    expect(left ? getComputedStyle(left).opacity : '0').toBe('0');
    const held = heldPoses();
    expectNear(held.start, lay, 1, 'start');
    resume();
    const gap = await largestGap(held.ms + 50);
    expect(card()).toBeNull();
    await wait(600);
    expect(face()).toBeNull();
    expect(handle.place).toBe('floating');
    expect(gap, 'the largest gap between two frames, in ms').toBeLessThan(100);
  });
});

describe('a book restored from the open column', () => {
  it('lifts off its place in the column, and the others close their ranks', async () => {
    const at = stage({ x: 560, y: 90, width: 800, height: 820 }, false);
    await at.pictures.decode(at.covers.light, document);
    await at.pictures.decode(at.covers.dark, document);
    for (const key of ['dark', 'light'] as const) {
      at.layer.open(at.book(key, at.covers[key])).stash();
      await wait(800);
    }
    document.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click();
    await wait(700);
    const pressed = document.querySelector<HTMLButtonElement>('.asi-stash__face[aria-label="dark"]')!;
    const lay = boxOf(pressed.parentElement!);
    pressed.click();
    const held = heldPoses();
    expectNear(held.start, lay, 1, 'start');
    expect(document.querySelector('.asi-stash__face[aria-label="dark"]')).toBeNull();
    resume();
    await wait(1200);
    expect(face()).toBeNull();
    expect(document.querySelectorAll('.asi-stash__card')).toHaveLength(1);
  });
});

describe('an external stash card (pinned book-page preview) stashed and restored', () => {
  it('flies from the preview box into the stash card and flies back out to the preview box on restore', async () => {
    const at = stage({ x: 560, y: 90, width: 800, height: 820 }, false);
    await at.pictures.decode(at.covers.light, document);
    const previewBox: Rect = { x: 420, y: 140, width: 340, height: 440 };
    let revealed = 0;
    at.layer.stashCard({
      label: 'Bookmark Page 14',
      cover: at.covers.light,
      from: previewBox,
      corner: 10,
      target: () => previewBox,
      onShow: () => { revealed++; },
      onClose: () => undefined,
    });
    const card = (): HTMLElement | null => document.querySelector<HTMLElement>('.asi-stash__face[aria-label="Bookmark Page 14"]')?.parentElement ?? null;
    const inHeld = heldPoses();
    expectNear(inHeld.start, previewBox, 1, 'stash start');
    expect(getComputedStyle(card()!).visibility).toBe('hidden');
    resume();
    await wait(inHeld.ms + 120);
    expect(face()).toBeNull();
    expect(getComputedStyle(card()!).visibility).toBe('visible');
    expectNear(boxOf(card()!), inHeld.end, 1, 'stash landing');

    // Clicking the stash heap flies the card back out to previewBox and reveals the preview on landing.
    const lay = boxOf(card()!);
    document.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click();
    const outHeld = heldPoses();
    expectNear(outHeld.start, lay, 1, 'restore start');
    expectNear(outHeld.end, previewBox, 1, 'restore end');
    expect(revealed).toBe(0);
    resume();
    await wait(outHeld.ms + 300);
    expect(revealed).toBe(1);
    expect(face()).toBeNull();
    expect(card()).toBeNull();
  });
});
