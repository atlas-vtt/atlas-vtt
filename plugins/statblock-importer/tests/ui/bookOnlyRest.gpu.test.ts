import { afterEach, beforeAll, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { stage, type StageLayout } from '../support/flightStage';

/**
 * A book in book only in the real panel layer, under a real pointer: the panel's ground shows where no page lies only
 * while a bar shows, the pointer over the top row, and not over a page alone. The layer around the panel's host is an `.asi-importer` like the host and never
 * rests, which once kept the ground for good.
 */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

for (const [layout, empty] of [['first', 'left'], ['last', 'right']] as [StageLayout, 'left' | 'right'][]) {
  it(`shows the ground in the ${empty} half with the pointer over the top row, and the map again over a page or once it left`, async () => {
    const at = stage({ x: 200, y: 80, width: 1000, height: 700 }, false);
    at.layer.open(at.book('book', at.covers.light, { bookOnly: true, layout }));
    await wait(900);
    const frame = document.querySelector<HTMLElement>('.asi-panel')!;
    const spread = frame.querySelector<HTMLElement>('.asi-reader__spread')!;
    const half = frame.querySelector(`.asi-book-slot[data-side='${empty}']`)!.getBoundingClientRect();
    const point: [number, number] = [half.left + half.width / 2, half.top + half.height * 0.6];
    const seen = (): unknown[] => [getComputedStyle(spread).backgroundColor !== 'rgba(0, 0, 0, 0)', frame.contains(document.elementFromPoint(...point))];

    await userEvent.hover(frame.querySelector('.asi-book-page')!);
    await wait(500);
    expect(seen(), 'with the pointer over a page').toEqual([false, false]);
    const box = frame.getBoundingClientRect();
    await userEvent.hover(document.body, { position: { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + 10) } });
    await wait(500);
    expect(seen(), 'with the pointer over the top row').toEqual([true, true]);
    await userEvent.click(frame.querySelector('.asi-book-page')!);
    await userEvent.hover(document.body, { position: { x: 20, y: 20 } });
    await wait(1200);
    expect(seen(), 'once the pointer left').toEqual([false, false]);
  });
}
