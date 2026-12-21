import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { followResize } from '../../src/panels/panelPointer';
import { widthOf } from '../../src/panels/panelShape';
import type { ResizeEdge } from '../../src/panels/panelGeometry';
import { spreadShape } from '../../src/ui/read/spreadShape';
import { THEME, type Box } from '../support/bookOnlyPanel';
import { hugging, MAP, pagesBox } from '../support/hugPanel';
import { PAGE, type MountedSpread } from './pageTurnScene';

/**
 * A book-only panel resized by its edges with the real spread in it, frame by frame: while the edge is dragged the
 * pages follow the box, and from the last frame of the drag to the pages laid out at the new size no frame shows them
 * at another size. Each frame's box is read in its own callbacks, before it is drawn and after everything a task did.
 */

let mounted: MountedSpread | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
  document.body.style.cssText = `${THEME} margin: 0; background: rgb(${MAP.join(' ')})`;
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.replaceChildren();
});

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
/** A task of its own after the frame just drawn, as a pointer's events come: not inside the next frame's callbacks. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const pointer = (type: string, x: number, y: number): PointerEvent => new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true });
const sameBox = (a: Box, b: Box): boolean => a.every((value, index) => Math.abs(value - b[index]!) <= 1);

for (const [edge, dx, dy] of [['se', 0, 160], ['w', 140, 0], ['n', 0, -120]] as [ResizeEdge, number, number][]) {
  it(`shows no frame at another size between the drag's last frame and the pages laid out anew, by the ${edge} edge`, async () => {
    const shape = spreadShape(PAGE, 'single')!;
    const made = await hugging('single', 640, 2);
    mounted = made.spread;
    const { frame } = made.parts;
    const start = { x: 40, y: 30 + (dy < 0 ? 200 : 0), width: widthOf(shape, 640), height: 640 };
    Object.assign(frame.style, { left: `${start.x}px`, top: `${start.y}px` });
    await nextFrame();
    const handle = frame.createDiv({ cls: 'asi-panel__edge' });
    const [x0, y0] = [500, 400];
    followResize(frame, handle, pointer('pointerdown', x0, y0), edge, start, { width: 1500, height: 1000 }, shape, () => undefined);
    const drag: Box[] = [];
    for (let step = 1; step <= 10; step++) {
      await nextTask();
      document.dispatchEvent(pointer('pointermove', x0 + (dx * step) / 10, y0 + (dy * step) / 10));
      await nextFrame();
      drag.push(pagesBox(made.parts));
    }
    const last = drag.at(-1)!;
    await nextTask();
    document.dispatchEvent(pointer('pointerup', x0 + dx, y0 + dy));
    const after: Box[] = [];
    for (let frames = 0; frames < 40; frames++) {
      await nextFrame();
      after.push(pagesBox(made.parts));
    }
    const settled = after.at(-1)!;
    expect(sameBox(settled, last), `the pages settle on the box the drag ended on: ${JSON.stringify({ last, settled })}`).toBe(true);
    const off = after.filter((each) => !sameBox(each, last) && !sameBox(each, settled));
    expect(off, `frames after the release at another size, the drag ending at ${JSON.stringify(last)}`).toEqual([]);
  });
}
