import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { LEAF_MS } from '../../src/ui/read/leafTurn';
import { mountTurnScene, type TurnScene } from './pageTurnScene';

/**
 * A page turn in the browser, laid out by the importer's stylesheet: held at fixed points of the turn, the leaf stands
 * over the side it leaves early and over the side it lands on late, the real page slots under it never move, and
 * once it lies down nothing of it is left. One more turn while a leaf turns ends that leaf.
 */

const VIEW = { width: 1200, height: 900 };
let scene: TurnScene | null = null;

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
});

afterEach(() => {
  scene?.unmount();
  scene = null;
});

const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
const turnLayer = (root: HTMLElement): HTMLElement => root.querySelector<HTMLElement>('.asi-page-turn') as HTMLElement;
const slots = (root: HTMLElement): DOMRect[] => [...root.querySelectorAll('.asi-book-slot')].map((slot) => slot.getBoundingClientRect());

/** Where the strips of the leaf stand on screen, all of them together. */
function leafBox(root: HTMLElement): { left: number; right: number } {
  const boxes = [...root.querySelectorAll('.asi-page-turn__strip')].map((strip) => strip.getBoundingClientRect());
  expect(boxes.length).toBeGreaterThan(0);
  return { left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)) };
}

/** The spine: the middle between the left slot's right edge and the right slot's left edge. */
function spine(root: HTMLElement): number {
  const left = root.querySelector('.asi-book-slot[data-side="left"]')?.getBoundingClientRect();
  const right = root.querySelector('.asi-book-slot[data-side="right"]')?.getBoundingClientRect();
  if (!left || !right) throw new Error('no spread');
  return (left.right + right.left) / 2;
}

/** Every animation of the turn held at `share` of its length. */
async function holdAt(share: number): Promise<void> {
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = LEAF_MS * share;
  }
  await frame();
}

describe('a spread turned forward', () => {
  it('lifts its leaf off the right page early and lays it on the left late, over slots that stay where they are', async () => {
    scene = await mountTurnScene({ layout: 'spread', page: 1, ...VIEW });
    const { root } = scene;
    const before = slots(root);
    const middle = spine(root);
    scene.dispatch({ type: 'step', step: 1, pageCount: 8 });
    await holdAt(0.15);
    const early = leafBox(root);
    expect(early.left).toBeGreaterThanOrEqual(middle - 2);
    expect(early.right).toBeGreaterThan(middle + 100);
    await holdAt(0.85);
    const late = leafBox(root);
    expect(late.right).toBeLessThanOrEqual(middle + 2);
    expect(late.left).toBeLessThan(middle - 100);
    expect(slots(root)).toEqual(before);
    for (const animation of document.getAnimations()) animation.finish();
    await frame();
    expect(turnLayer(root).childElementCount).toBe(0);
    expect(turnLayer(root).dataset.hides).toBeUndefined();
  });

  it('ends a leaf still turning when the next turn comes, and leaves one leaf', async () => {
    scene = await mountTurnScene({ layout: 'spread', page: 1, ...VIEW });
    scene.dispatch({ type: 'step', step: 1, pageCount: 8 });
    await holdAt(0.4);
    await new Promise((done) => setTimeout(done, 200));
    scene.dispatch({ type: 'step', step: 1, pageCount: 8 });
    expect(scene.root.querySelectorAll('.asi-page-turn__leaf')).toHaveLength(1);
  });
});

describe('a turn as it plays', () => {
  it('draws every frame of a forward spread turn in time, then takes the leaf away', async () => {
    scene = await mountTurnScene({ layout: 'spread', page: 1, ...VIEW });
    const layer = turnLayer(scene.root);
    for (let at = 0; at < 10; at++) await frame();
    scene.dispatch({ type: 'step', step: 1, pageCount: 8 });
    const stamps: number[] = [await frame()];
    while (layer.childElementCount > 0 && stamps.length < 200) stamps.push(await frame());
    const gaps = stamps.slice(1).map((stamp, at) => stamp - (stamps[at] ?? stamp));
    console.info(`page turn in headless Chromium at ${VIEW.width}×${VIEW.height}: ${gaps.length} frames, largest gap ${Math.max(...gaps).toFixed(1)} ms, gaps ${gaps.map((gap) => gap.toFixed(1)).join(' ')}`);
    expect(layer.childElementCount).toBe(0);
    expect(Math.max(...gaps)).toBeLessThan(100);
  });
});
