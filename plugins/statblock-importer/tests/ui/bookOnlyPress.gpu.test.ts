import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { stage, type StageLayout } from '../support/flightStage';

/**
 * A book in book only on a spread with one page, in the real panel layer with its own motion and the importer's
 * stylesheet: where no page lies the map shows, and a press there reaches the map, while the page beside it keeps its
 * presses. In the app the frame's motion once wrote presses back onto the frame, which a frame drawn by hand never had.
 */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

for (const [layout, empty] of [['first', 'left'], ['last', 'right']] as [StageLayout, 'left' | 'right'][]) {
  it(`lets a press in the ${empty} half of a spread with one page through to the map, and keeps the page's`, async () => {
    const at = stage({ x: 200, y: 80, width: 1000, height: 700 }, false);
    at.layer.open(at.book('book', at.covers.light, { bookOnly: true, layout }));
    await wait(900);
    const frame = document.querySelector('.asi-panel')!;
    expect(frame.hasAttribute('data-shaped')).toBe(true);
    const half = (side: 'left' | 'right'): DOMRect => frame.querySelector(`.asi-book-slot[data-side='${side}']`)!.getBoundingClientRect();
    const middle = (box: DOMRect, down: number): [number, number] => [box.left + box.width / 2, box.top + box.height * down];
    const pressed = (box: DOMRect): boolean[] => [0.3, 0.6, 0.9].map((down) => frame.contains(document.elementFromPoint(...middle(box, down))));
    expect(pressed(half(empty)), 'presses in the half without a page reach the panel').toEqual([false, false, false]);
    expect(pressed(half(empty === 'left' ? 'right' : 'left')), 'presses on the page reach the panel').toEqual([true, true, true]);
  });
}
