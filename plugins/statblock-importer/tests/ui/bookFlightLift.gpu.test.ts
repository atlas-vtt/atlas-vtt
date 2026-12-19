import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { face, nextFrame, stage } from '../support/flightStage';

/**
 * A book opened by a double-click on its cover, in the real panel layer: its cover lifts off the card within a frame or
 * two of the press, while the page the panel mounts takes a long first render, as a book's reader does. In the app that
 * render ran in the press's own task, before the flight could start. A book restored from the heap lifts off as soon.
 */

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

it('lifts the cover off its card within two frames of the press, whatever the page takes to render', async () => {
  const at = stage({ x: 620, y: 90, width: 800, height: 820 });
  await at.pictures.decode(at.covers.light, document);
  const card = at.cards[1]!;
  const { left, top, width, height } = card.getBoundingClientRect();
  let pressed = 0;
  card.addEventListener('dblclick', () => {
    pressed = performance.now();
    at.layer.open(at.book('light', at.covers.light, { renderMs: 200 }), { x: left, y: top, width, height });
  });
  card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await nextFrame();
  const moving = face()?.getAnimations()[0];
  if (!moving) throw new Error('no flight');
  await moving.ready;
  expect(Number(moving.startTime) - pressed, 'ms from the press to the cover setting out').toBeLessThan(40);
});

it('lifts the cover off the heap within two frames of the press that restores it, as a link from a note to a minimised book does', async () => {
  const at = stage({ x: 620, y: 90, width: 800, height: 820 }, false);
  await at.pictures.decode(at.covers.light, document);
  const handle = at.layer.open(at.book('light', at.covers.light, { renderMs: 200 }));
  await new Promise((done) => setTimeout(done, 600));
  handle.stash();
  await new Promise((done) => setTimeout(done, 900));
  const heap = document.querySelector<HTMLButtonElement>('.asi-stash__heap');
  if (!heap) throw new Error('no heap');
  let pressed = 0;
  heap.addEventListener('click', () => {
    pressed = performance.now();
  }, { capture: true });
  heap.click();
  await nextFrame();
  const moving = face()?.getAnimations()[0];
  if (!moving) throw new Error('no flight');
  await moving.ready;
  expect(Number(moving.startTime) - pressed, 'ms from the press to the cover setting out').toBeLessThan(40);
});
