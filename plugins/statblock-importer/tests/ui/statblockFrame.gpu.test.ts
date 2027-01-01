import React from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { withArt, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import { useBookView, useDraft } from '../../src/ui/scan/book/BookContext';
import { ArtMark } from '../../src/ui/scan/book/PageOverlays';
import { useTurnDrawn } from '../../src/ui/scan/book/revealPlace';
import { StatblockBox } from '../../src/ui/scan/book/StatblockBox';
import { Strip } from '../../src/ui/scan/book/Strip';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

/**
 * A statblock's frame on its page and the strip beside it, laid out by the importer's stylesheet in Chromium and worked
 * with the mouse: every edge and corner of the picked frame is held where it is drawn and moves its own sides, what can
 * be done with the frame stands clear of it, the question about a value stands in the strip and nowhere over the page,
 * and a turn to a statblock shows it where the page is larger than the view.
 */

const PAGE = { width: 600, height: 800 };
const FRAME: Rect = [60, 120, 300, 480];

/** Aboleth at `rect`, its hit points in doubt, and Goblin right under it. */
function book(rect: Rect = FRAME): BookDraft {
  const below: Rect = [rect[0], Math.min(rect[3] + 10, 780), rect[2], 790];
  return tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [{ ...fiveE(1, 'Aboleth', {}, ['hp-unchecked']), rect }, { ...fiveE(1, 'Goblin'), id: 'statblock-9', rect: below }], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'B' });
}

let harness: BookHarness | null = null;

/** The page at `zoom` screen pixels a point, in the book's own markup in a panel of `width` by `height`. */
function mount(draft: BookDraft, [width, height]: readonly [number, number], zoom = 1): HTMLElement {
  const sized = { width: PAGE.width * zoom, height: PAGE.height * zoom };
  const div = (className: string, children: React.ReactNode, style?: React.CSSProperties): React.ReactElement => React.createElement('div', { className, style }, children);
  function Sheet(): React.JSX.Element {
    const { viewer, dispatch } = useBookView();
    useTurnDrawn(viewer.turn, dispatch);
    const parts = partsOn(useDraft().statblocks, 1).map((part) => React.createElement(StatblockBox, { key: part.statblock.id, part, page: PAGE }));
    const art = useDraft().statblocks.flatMap((statblock) => (statblock.art?.kind === 'crop' ? [React.createElement(ArtMark, { key: `art-${statblock.id}`, statblock, crop: statblock.art.crop, page: PAGE })] : []));
    return div('asi-book-page', [...parts, ...art, React.createElement(TeachOverlay, { key: 'teach', page: 1, size: PAGE }), React.createElement('button', { key: 'turn', type: 'button', hidden: true, 'data-turn': true, onClick: () => dispatch({ type: 'goto', page: 1, pageCount: 9, show: 'statblock-1' }) })], sized);
  }
  const spread = div('asi-book__spread', div('asi-book-spread', div('asi-book-spread__pages', div('asi-book-spread__layer', div('asi-book-slot', React.createElement(Sheet), sized)), sized)));
  const main = div('asi-book__main', [React.cloneElement(spread, { key: 'spread' }), React.createElement(Strip, { key: 'strip', onUndo: () => undefined })]);
  const shell = div('asi-importer asi-view', div('asi-scan asi-book-shell', div('asi-scan__body', div('asi-book', [React.createElement('div', { key: 'bar', className: 'asi-book-bar', style: { height: 40 } }), React.cloneElement(main, { key: 'main' })]), { height })), { position: 'fixed', left: 0, top: 0, width, height });
  harness = renderInBook(shell, draft, null, { template: bookTemplate(draft) }, 1, {}, { teacher: { frame: async () => undefined, unframe: async () => undefined, fix: async () => undefined, seen: () => undefined }, teaches: true });
  const root = harness.host.querySelector<HTMLElement>('.asi-importer');
  if (!root) throw new Error('no panel');
  return root;
}

const one = (root: HTMLElement, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const middle = (element: Element): [number, number] => {
  const box = element.getBoundingClientRect();
  return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
};
const inside = (inner: DOMRect, outer: DOMRect): boolean => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

/** A real press of the mouse at `from`, let go at `to`. */
async function drag(from: readonly [number, number], to: readonly [number, number] = from): Promise<void> {
  const frame = window.frameElement?.getBoundingClientRect();
  const [left, top] = [frame?.left ?? 0, frame?.top ?? 0];
  const browser = cdp() as unknown as { send(method: string, params: Record<string, unknown>): Promise<unknown> };
  // What the mouse does reaches React as it does in Obsidian, outside of any `act`.
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  const mouse = (type: string, [x, y]: readonly [number, number], buttons: number): Promise<unknown> => browser.send('Input.dispatchMouseEvent', { type, x: left + x, y: top + y, button: type === 'mouseMoved' && buttons === 0 ? 'none' : 'left', buttons, clickCount: 1 });
  await mouse('mouseMoved', from, 0);
  await mouse('mousePressed', from, 1);
  if (to !== from) await mouse('mouseMoved', to, 1);
  await mouse('mouseReleased', to, 0);
  await new Promise((done) => requestAnimationFrame(done));
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
}

const rectOf = (id: string): readonly number[] => (harness?.draft().statblocks.find((statblock) => statblock.id === id)?.rect ?? []).map(Math.round);
const pick = (root: HTMLElement): Promise<void> => drag([middle(one(root, '.asi-book-box__pick'))[0], middle(one(root, '.asi-book-box__pick'))[1]]);

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(() => {
  harness?.unmount();
  harness = null;
});

describe('the frame of the statblock picked', () => {
  const MOVED: Readonly<Record<string, Rect>> = {
    '[data-edge="n"]': [60, 90, 300, 480],
    '[data-edge="s"]': [60, 120, 300, 450],
    '[data-edge="w"]': [40, 120, 300, 480],
    '[data-edge="e"]': [60, 120, 280, 480],
    '[data-corner="ne"]': [60, 90, 280, 480],
    '[data-corner="sw"]': [40, 120, 300, 450],
    '[data-corner="se"]': [60, 120, 280, 450],
  };
  for (const [grip, rect] of Object.entries(MOVED)) {
    it(`is drawn by ${grip} where the mouse takes it, the sides across staying, and the statblock under it untouched`, async () => {
      const root = mount(book(), [1400, 900]);
      await pick(root);
      const from = middle(one(root, `.asi-frame-grips ${grip}`));
      await drag(from, [from[0] - 20, from[1] - 30]);
      expect([rectOf('statblock-1'), rectOf('statblock-9')]).toEqual([rect, [60, 490, 300, 790]]);
    });
  }

  it('is ticked by the mark on its corner, which stands over the grips, and stays picked', async () => {
    const root = mount(book(), [1400, 900]);
    await pick(root);
    await drag(middle(one(root, '.asi-book-box__tick')));
    expect(harness?.draft().statblocks[0]).toMatchObject({ included: false, unticked: true });
    expect([rectOf('statblock-1'), harness?.viewer().picked]).toEqual([[...FRAME], true]);
  });

  it('has what can be done with it clear of the frame, and inside its lower edge where the page ends there, each pressed where it is', async () => {
    for (const [rect, within] of [[FRAME, false], [[60, 300, 300, 780], true]] as const) {
      const root = mount(book(rect), [1400, 900]);
      await pick(root);
      const [actions, frame] = [one(root, '.asi-book-box__actions').getBoundingClientRect(), one(root, '.asi-book-box').getBoundingClientRect()];
      expect([inside(actions, frame), apart(actions, frame)], JSON.stringify({ actions, frame })).toEqual([within, !within]);
      for (const button of root.querySelectorAll('.asi-book-box__actions button')) expect(document.elementFromPoint(...middle(button))?.closest('button')).toBe(button);
      harness?.unmount();
    }
  });

  it('has what can be done with it over the token ring of a picture right under the frame, and out of the way while that ring is moved', async () => {
    const plain = book();
    const ring: Rect = [60, 490, 200, 630];
    const root = mount({ ...plain, statblocks: plain.statblocks.map((statblock) => (statblock.id === 'statblock-9' ? withArt(statblock, { kind: 'crop', crop: { page: 1, rect: ring } }) : statblock)) }, [1400, 900]);
    await pick(root);
    const [actions, square] = ['.asi-book-box__actions', '.asi-book-art'].map((each) => one(root, each).getBoundingClientRect());
    if (!actions || !square) throw new Error('not laid out');
    expect(apart(actions, square)).toBe(false);
    for (const button of root.querySelectorAll('.asi-book-box__actions button')) expect(document.elementFromPoint(...middle(button))?.closest('button')).toBe(button);

    let whileMoved: number | null = null;
    const look = (): void => { whileMoved = root.querySelectorAll('.asi-book-box__actions').length; };
    window.addEventListener('pointerup', look, { capture: true, once: true });
    const from: [number, number] = [square.left + 100, square.bottom - 20];
    await drag(from, [from[0] + 30, from[1] + 40]);
    expect([whileMoved, root.querySelectorAll('.asi-book-box__actions').length]).toEqual([0, 1]);
    expect(harness?.draft().statblocks[1]?.art).toMatchObject({ crop: { rect: [90, 530, 230, 670] } });
  });

  it('is removed by the bin under it, and its place is free for the next statblock to be picked', async () => {
    const root = mount(book(), [1400, 900]);
    await pick(root);
    await drag(middle(one(root, '[aria-label="Remove statblock"]')));
    expect(harness?.draft().statblocks.map((statblock) => statblock.id)).toEqual(['statblock-9']);
  });
});

describe('the question about the statblock shown', () => {
  for (const size of [[1400, 900], [900, 700], [374, 680]] as const) {
    it(`stands whole in the strip of a panel ${size[0]} by ${size[1]}, nowhere over the pages, each answer pressed where it is`, async () => {
      const root = mount(book(), size, 0.5);
      harness?.open('statblock-1');
      // The statblock has come in.
      await new Promise((done) => setTimeout(done, 500));
      const question = one(root, '.asi-question');
      const [own, strip, pages] = [question, one(root, '.asi-book-strip'), one(root, '.asi-book__spread')].map((each) => each.getBoundingClientRect());
      if (!own || !strip || !pages) throw new Error('not laid out');
      expect([inside(own, strip), apart(own, pages)], JSON.stringify({ own, strip, pages })).toEqual([true, true]);
      const answers = [...question.querySelectorAll('button')];
      expect(answers.length).toBeGreaterThan(2);
      for (const button of answers) expect(document.elementFromPoint(...middle(button))?.closest('button')).toBe(button);
    });
  }
});

describe('a turn to a statblock on a page larger than the view', () => {
  it('scrolls the pages to it, and nothing scrolls them while it is only shown', async () => {
    const root = mount(book([60, 900 / 3, 300, 1000 / 3]), [1000, 500], 3);
    const view = one(root, '.asi-book-spread');
    [view.scrollLeft, view.scrollTop] = [PAGE.width * 3, PAGE.height * 3];
    const before = [view.scrollLeft, view.scrollTop];
    const box = (): DOMRect => one(root, '.asi-book-box').getBoundingClientRect();
    expect([before[0] !== 0, apart(box(), view.getBoundingClientRect())]).toEqual([true, true]);
    harness?.click(one(root, '[data-turn]'));
    await new Promise((done) => requestAnimationFrame(done));
    const [place, edges] = [box(), view.getBoundingClientRect()];
    expect([place.left >= edges.left && place.left < edges.right, place.top >= edges.top && place.top < edges.bottom], JSON.stringify({ place, edges })).toEqual([true, true]);
  });
});
