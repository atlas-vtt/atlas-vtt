import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { face, nextFrame, stage, type StageLayout } from '../support/flightStage';

/**
 * Where a book opened from Atlas's Books tab lands, in the real panel layer, frame by frame: on the page that shows its
 * cover or stands for it (one page; the right page of a spread, the cover itself on the first; the left page of a last
 * page alone), and it gives way there in place, never fading over the pages beside or across that page.
 */

type Box = [number, number, number, number];
type Seen = { box: Box; opacity: number };
const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left, top, width, height];
};
const near = (a: Box, b: Box): boolean => a.every((value, index) => Math.abs(value - b[index]!) <= 1);

/** The page a cover lands on, as the book opens on `layout`. */
const landing: Record<StageLayout, string> = { single: 'single', first: 'right', spread: 'right', last: 'left' };
const opened: Record<StageLayout, string> = { single: 'one page', first: 'its first spread', spread: 'a spread further in', last: 'its last page alone on the left' };

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

for (const bookOnly of [false, true]) {
  describe(bookOnly ? 'in book only' : 'in the standard view', () => {
    for (const layout of ['single', 'first', 'spread', 'last'] as StageLayout[]) {
      it(`lands on the page and gives way there, opened on ${opened[layout]}`, async () => {
        const at = stage({ x: 300, y: 90, width: 1100, height: 760 });
        await at.pictures.decode(at.covers.light, document);
        at.layer.open(at.book('light', at.covers.light, { bookOnly, layout }), (() => { const { left, top, width, height } = at.cards[1]!.getBoundingClientRect(); return { x: left, y: top, width, height }; })());
        const seen: Seen[] = [];
        for (let frames = 0; frames < 120 && (seen.length === 0 || face()); frames++) {
          await nextFrame();
          const flying = face();
          if (flying) seen.push({ box: boxOf(flying), opacity: Number(getComputedStyle(flying).opacity) });
        }
        expect(face(), 'the flight is over').toBeNull();
        const target = boxOf(document.querySelector(`.asi-book-slot[data-side='${landing[layout]}'] .asi-book-page`)!);
        const fading = seen.filter((each) => each.opacity < 1);
        const landed = seen.filter((each) => each.opacity === 1).at(-1);
        expect(landed && near(landed.box, target), `the cover's last frame before it gives way, ${JSON.stringify(landed?.box)}, on the page ${JSON.stringify(target)}`).toBe(true);
        expect(fading.filter((each) => !near(each.box, target)), `frames where the cover gives way off the page ${JSON.stringify(target)}`).toEqual([]);
      });
    }
  });
}
