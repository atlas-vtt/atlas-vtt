import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { useInView } from '../../src/ui/scan/book/cardInView';
import { cardPlace } from '../../src/ui/scan/book/cardPlace';
import { Button } from '../../src/ui/kit/button';

/**
 * A question's card over a page, laid out by the importer's stylesheet in a panel of the least size the panel allows
 * and of a large one, floating and over the whole view, kept in the view by its hook: the view turned to the card's page
 * scrolls the least that shows the card where it stands, by what it asks about, also a card that stood there before;
 * a card that comes without a turn scrolls nothing; a zoom that scrolls nothing moves the card back inside the view;
 * and a press on each of its buttons lands on that button, not on the sheet beside it. In a panel as narrow as the
 * panel in the middle of a small window its answers wrap inside it, each standing in the view.
 */

const SIZES = [[480, 360], [374, 680], [1400, 900]] as const;
const PANELS = ['floating', 'full'] as const;
/** A page zoomed far past its view. */
const PAGE = { width: 1800, height: 2400 };
/** A page that fits its view, and how far a zoom makes it larger than the view. */
const FITTING = { width: 300, height: 120 };
const ZOOMED = 8;

function book(width: number, height: number, panel: string, sheet = PAGE): HTMLElement {
  const root = document.createElement('div');
  root.className = 'asi-importer asi-view';
  root.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: ${height}px`;
  const sized = `style="width: ${sheet.width}px; height: ${sheet.height}px"`;
  root.innerHTML = `
    <div class="asi-scan asi-book-shell" data-tool="statblocks" data-panel="${panel}">
      <div class="asi-header asi-book-header" style="height: 40px"></div>
      <div class="asi-scan__body">
      <div class="asi-book">
        <div class="asi-book-bar" style="height: 40px"></div>
        <div class="asi-book__main">
          <div class="asi-book__spread">
            <div class="asi-book-spread">
              <div class="asi-book-spread__pages" ${sized}>
                <div class="asi-book-spread__layer">
                  <div class="asi-book-slot" ${sized}><div class="asi-book-page" ${sized}></div></div>
                </div>
              </div>
            </div>
          </div>
          <div class="asi-book-strip"><div class="asi-book-strip__scroller"><button type="button" style="width: 100%; height: 2000px">Attacks</button></div></div>
        </div>
      </div>
      </div>
    </div>`;
  document.body.append(root);
  return root;
}

/** Where values were read: a line in the middle of the page, one at its far corner, one at its start and one at the end of its first line. */
const ASKED: Rect = [800, 1200, 1100, 1230];
const CORNER: Rect = [1500, 2300, 1782, 2376];
const START: Rect = [18, 10, 200, 24];
const TOP_END: Rect = [1500, 10, 1782, 24];

/** The card of the value read at `asked`, standing by it. */
/** The card of the value read at `asked`; `typing`: its Type field is open. */
function Card({ asked, turned, typing = false }: { asked: Rect; turned: boolean; typing?: boolean }): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  const placed = cardPlace(asked, PAGE);
  const inView = useInView(card, 'Movement', turned, asked, PAGE);
  const answer = (name: string): React.ReactElement => React.createElement(Button, { key: name, type: 'button', variant: 'secondary', size: 'sm' }, name);
  return React.createElement('div', { ref: card, className: 'asi-teach-card asi-value-card', role: 'group', style: { ...placed.style, ...inView }, 'data-above': placed.above || undefined },
    React.createElement('p', { className: 'asi-value-card__field' }, 'Movement'),
    React.createElement('p', { className: 'asi-teach-card__question' }, 'Nothing was read.'),
    typing
      ? React.createElement('div', { className: 'asi-value-card__type' }, React.createElement('input', { className: 'asi-value-card__input', 'aria-label': 'Movement' }), answer('Set'))
      : React.createElement('div', { className: 'asi-teach-card__answers' }, React.createElement(Button, { key: 'point', type: 'button', variant: 'ghost', size: 'icon', 'aria-label': 'Point on page' }, '+'), ...['Right', 'Empty', 'Type'].map(answer)));
}

let mounted: Root | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  document.body.replaceChildren();
});

const frames = async (count: number): Promise<void> => {
  for (let at = 0; at < count; at++) await new Promise((done) => requestAnimationFrame(done));
};

const inside = (inner: DOMRect, outer: DOMRect): boolean => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;

/** The card asked now, mounted on the page with its hook; `turned`: the view was turned to its page. */
function mount(root: HTMLElement, asked: Rect, turned = true, typing = false): HTMLElement {
  const sheet = root.querySelector<HTMLElement>('.asi-book-page');
  if (!sheet) throw new Error('no page');
  mounted = mounted ?? createRoot(sheet);
  act(() => mounted?.render(React.createElement(Card, { asked, turned, typing })));
  const card = root.querySelector<HTMLElement>('.asi-teach-card');
  if (!card) throw new Error('no card');
  return card;
}

/** The card stands whole in the view and in the panel, and each of its buttons takes a press where it is. */
function shownWhole(root: HTMLElement, view: HTMLElement, card: HTMLElement): void {
  const said = JSON.stringify({ card: card.getBoundingClientRect(), view: view.getBoundingClientRect(), root: root.getBoundingClientRect() });
  expect(inside(card.getBoundingClientRect(), view.getBoundingClientRect()), said).toBe(true);
  expect(inside(card.getBoundingClientRect(), root.getBoundingClientRect()), said).toBe(true);
  for (const button of card.querySelectorAll('button')) {
    const box = button.getBoundingClientRect();
    expect(document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)).toBe(button);
  }
}

/** The view scrolled to where the card stands, so it stands by what it asks about: moved at most the little the view cannot scroll, where the card reaches past the page's end. */
function byItsPlace(card: HTMLElement): void {
  const moved = ['--asi-card-x', '--asi-card-y'].map((property) => Math.abs(Number.parseFloat(card.style.getPropertyValue(property))));
  expect(Math.max(...moved), JSON.stringify(moved)).toBeLessThanOrEqual(card.offsetHeight);
}

/** Where `rect` of the page stands on screen. */
function onScreen(root: HTMLElement, rect: Rect): DOMRect {
  const sheet = root.querySelector<HTMLElement>('.asi-book-page')?.getBoundingClientRect();
  if (!sheet) throw new Error('no page');
  const [x, y] = [sheet.width / PAGE.width, sheet.height / PAGE.height];
  return new DOMRect(sheet.left + rect[0] * x, sheet.top + rect[1] * y, (rect[2] - rect[0]) * x, (rect[3] - rect[1]) * y);
}

describe('what a question\'s card asks about, once the view is turned to it', () => {
  for (const [width, height] of SIZES) {
    for (const panel of PANELS) {
      it(`stands in the view of a ${panel} panel ${width} by ${height} with its card, the view coming from below it`, () => {
        const root = book(width, height, panel);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        [view.scrollLeft, view.scrollTop] = [PAGE.width, PAGE.height];
        const card = mount(root, ASKED);
        const said = JSON.stringify({ asked: onScreen(root, ASKED), card: card.getBoundingClientRect(), view: view.getBoundingClientRect() });
        expect(inside(onScreen(root, ASKED), view.getBoundingClientRect()), said).toBe(true);
        shownWhole(root, view, card);
      });

      it(`stands in the view of a ${panel} panel ${width} by ${height} from its start where it is larger than the view, with its card`, () => {
        const root = book(width, height, panel);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        const large: Rect = [900, 600, 1790, 1900];
        const card = mount(root, large);
        const [start, edges] = [onScreen(root, large), view.getBoundingClientRect()];
        expect([start.left >= edges.left && start.left < edges.right, start.top >= edges.top && start.top < edges.bottom], JSON.stringify({ start, edges })).toEqual([true, true]);
        shownWhole(root, view, card);
      });
    }
  }
});

describe('a question\'s card over a page smaller than its row of answers', () => {
  /** A page shown whole in a narrow panel, narrower than the card's answers in a row. */
  const SMALL = { width: 180, height: 233 };

  for (const panel of PANELS) {
    for (const typing of [false, true]) {
      it(`wraps its ${typing ? 'Type field' : 'answers'} inside it in a ${panel} panel 374 points wide, each standing in the card and the view`, () => {
        const root = book(374, 680, panel, SMALL);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        const card = mount(root, ASKED, true, typing);
        const boxes = [...card.querySelectorAll('button, input')].map((each) => each.getBoundingClientRect());
        const said = JSON.stringify({ boxes, card: card.getBoundingClientRect(), view: view.getBoundingClientRect() });
        expect(boxes.map((box) => inside(box, card.getBoundingClientRect()) && inside(box, view.getBoundingClientRect())), said).toEqual(boxes.map(() => true));
        shownWhole(root, view, card);
        // The field, narrower than its 160 points here, takes the card's whole width, its button under it.
        const style = getComputedStyle(card);
        const room = card.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
        if (typing) expect(card.querySelector('input')?.getBoundingClientRect().width, said).toBeGreaterThanOrEqual(room - 0.5);
      });
    }
  }
});

describe('a question\'s card over a zoomed page', () => {
  const places: Record<string, Rect> = { 'at the far corner of the page': CORNER, 'at its start, the view panned away': START };
  for (const [width, height] of SIZES) {
    for (const panel of PANELS) {
      for (const [where, place] of Object.entries(places)) {
        it(`stands whole in the view of a ${panel} panel ${width} by ${height}, ${where}, by what it asks about, each button pressed where it is`, () => {
          const root = book(width, height, panel);
          const view = root.querySelector<HTMLElement>('.asi-book-spread');
          if (!view) throw new Error('no view');
          if (place === START) [view.scrollLeft, view.scrollTop] = [PAGE.width, PAGE.height];
          const card = mount(root, place);
          shownWhole(root, view, card);
          byItsPlace(card);
        });
      }

      it(`stands whole in the view of a ${panel} panel ${width} by ${height} by what it asks about once the view is turned to it, standing there before, and scrolls nothing before`, () => {
        const root = book(width, height, panel);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        [view.scrollLeft, view.scrollTop] = [PAGE.width, PAGE.height];
        const before = [view.scrollLeft, view.scrollTop];
        const card = mount(root, START, false);
        expect([view.scrollLeft, view.scrollTop]).toEqual(before);
        shownWhole(root, view, card);
        mount(root, START, true);
        shownWhole(root, view, card);
        byItsPlace(card);
      });

      it(`stands whole in the view of a ${panel} panel ${width} by ${height} once a zoom that scrolls nothing carries it past the view's edge`, async () => {
        const root = book(width, height, panel, FITTING);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        const card = mount(root, TOP_END);
        shownWhole(root, view, card);
        await frames(2);
        for (const each of root.querySelectorAll<HTMLElement>('.asi-book-spread__pages, .asi-book-slot, .asi-book-page')) {
          each.style.width = `${FITTING.width * ZOOMED}px`;
          each.style.height = `${FITTING.height * ZOOMED}px`;
        }
        await expect.poll(() => inside(card.getBoundingClientRect(), view.getBoundingClientRect()), { timeout: 1000 }).toBe(true);
        expect([view.scrollLeft, view.scrollTop]).toEqual([0, 0]);
        shownWhole(root, view, card);
      });

      it(`stands whole in the view of a ${panel} panel ${width} by ${height} once the page grows in the frame its question scrolled the view in`, async () => {
        const root = book(width, height, panel);
        const view = root.querySelector<HTMLElement>('.asi-book-spread');
        if (!view) throw new Error('no view');
        const card = mount(root, CORNER);
        // The scroll that revealed the question and the page's growth are told in one frame, before the card is drawn
        // where the first told it to go.
        for (const each of root.querySelectorAll<HTMLElement>('.asi-book-spread__pages, .asi-book-slot, .asi-book-page')) {
          each.style.width = `${PAGE.width * 1.5}px`;
          each.style.height = `${PAGE.height * 1.5}px`;
        }
        await frames(4);
        await expect.poll(() => inside(card.getBoundingClientRect(), view.getBoundingClientRect()), { timeout: 1000 }).toBe(true);
        shownWhole(root, view, card);
      });
    }
  }
});
