// @vitest-environment jsdom
import React, { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PanelRecord } from '../../src/panels/panelPlace';
import { PanelStash } from '../../src/panels/PanelStash';
import { CARD, CARD_GAP, cardTarget } from '../../src/panels/stashFan';
import { MotionGlobalConfig } from 'framer-motion';
import '../support/panelDom';
import { pointer, render } from './render';

let shown: { unmount: () => void } | null = null;
beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
});
afterEach(() => {
  MotionGlobalConfig.skipAnimations = false;
  shown?.unmount();
  shown = null;
  document.body.replaceChildren();
});

function stashed(id: number, cover: string | null): PanelRecord {
  return { id, key: `book-${id}`, label: `Book ${id}`, cover, mode: 'floating', place: 'stashed', rect: { x: 0, y: 0, width: 480, height: 360 }, z: id, stashedAt: id, busy: false };
}

const stashOf = (cards: PanelRecord[], place: (id: number, event: string) => void): React.ReactElement =>
  React.createElement('div', { className: 'asi-panels' }, React.createElement(PanelStash, { cards, depth: 1, actions: { place, stashOpened: () => undefined } }));

/** The stash of `cards`, newest first, as the layer draws it. */
function renderStash(cards: PanelRecord[]) {
  const place = vi.fn();
  const view = render(stashOf(cards, place));
  shown = view;
  const stash = view.container.querySelector<HTMLElement>('.asi-stash')!;
  const heap = view.container.querySelector<HTMLButtonElement>('.asi-stash__heap')!;
  const cardsLayer = view.container.querySelector<HTMLElement>('.asi-stash__cards')!;
  const books = (): HTMLElement[] => [...cardsLayer.querySelectorAll<HTMLElement>('.asi-stash__card')];
  const face = (name: string): HTMLButtonElement => cardsLayer.querySelector<HTMLButtonElement>(`.asi-stash__face[aria-label="${name}"]`)!;
  return { view, stash, heap, cardsLayer, books, face, place };
}

const click = (element: HTMLElement): void => act(() => element.click());
/** framer-motion sets even a skipped animation's values on the next frame. */
const nextFrame = (): Promise<void> => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 50); }));
const nameOf = (book: HTMLElement | undefined): string | null | undefined => book?.querySelector('.asi-stash__face')?.getAttribute('aria-label');
/** The book drawn over every other. */
const frontOf = (books: HTMLElement[]): string | null | undefined => nameOf([...books].sort((a, b) => Number(b.style.zIndex) - Number(a.style.zIndex))[0]);
const translateY = (book: HTMLElement): number => Number(/translateY\((-?[\d.]+)px\)/.exec(book.style.transform)?.[1] ?? 0);

it('shows every stashed book by its cover, or a book\'s face where it has none, and no card of its own', () => {
  const { stash, books } = renderStash([stashed(3, 'app://c.png'), stashed(2, null), stashed(1, 'app://a.png')]);
  expect(books().map(nameOf)).toEqual(['Book 3', 'Book 2', 'Book 1']);
  expect(books().map((book) => book.querySelector('img')?.getAttribute('src') ?? null)).toEqual(['app://c.png', null, 'app://a.png']);
  expect(stash.querySelectorAll('img')).toHaveLength(2);
});

it('lays the book stashed last in front, and a book stashed next over it', () => {
  const place = vi.fn();
  const { view, books } = renderStash([stashed(2, null), stashed(1, null)]);
  expect(frontOf(books())).toBe('Book 2');
  view.rerender(stashOf([stashed(3, null), stashed(2, null), stashed(1, null)], place));
  expect(frontOf(books())).toBe('Book 3');
  expect([...books()].sort((a, b) => Number(b.style.zIndex) - Number(a.style.zIndex)).map(nameOf)).toEqual(['Book 3', 'Book 2', 'Book 1']);
});

it('brings a single book back on one press, the heap named for it and saying what a press does', () => {
  const { heap, place } = renderStash([stashed(1, 'app://a.png')]);
  expect(heap.getAttribute('aria-label')).toBe('Book 1');
  expect(heap.getAttribute('aria-description')).toBe('Brings the book back');
  expect(heap.hasAttribute('aria-expanded')).toBe(false);
  click(heap);
  expect(place.mock.calls).toEqual([[1, 'show']]);
});

it('opens several into a column on a press, the heap saying how many, the front book lowest and the others above it in order', async () => {
  const { heap, books, cardsLayer, place } = renderStash([stashed(3, null), stashed(2, null), stashed(1, null)]);
  // jsdom lays nothing out: the heap stands 900 px below the layer's top.
  vi.spyOn(heap, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 8, y: 782, width: 84, height: 118 }));
  expect(heap.getAttribute('aria-label')).toBe('3 stashed books');
  expect(heap.getAttribute('aria-expanded')).toBe('false');
  expect(books().every((book) => book.hasAttribute('inert'))).toBe(true);
  click(heap);
  expect(heap.getAttribute('aria-expanded')).toBe('true');
  expect(cardsLayer.hasAttribute('data-open')).toBe(true);
  expect(books().some((book) => book.hasAttribute('inert'))).toBe(false);
  await nextFrame();
  const heights = books().map(translateY);
  expect(heights[1]).toBeLessThan(heights[0]!);
  expect(heights[2]).toBeLessThan(heights[1]!);
  expect(heights[0]! - heights[1]!).toBeCloseTo(CARD.height + CARD_GAP);
  expect(place).not.toHaveBeenCalled();
});

it('names each book in the column by its name and says what a press on it does', () => {
  const { books } = renderStash([stashed(2, null), stashed(1, null)]);
  expect(books().map((book) => [nameOf(book), book.querySelector('.asi-stash__face')?.getAttribute('aria-description')])).toEqual([['Book 2', 'Brings the book back'], ['Book 1', 'Brings the book back']]);
});

it('brings back the book pressed in the column and closes the column', () => {
  const { heap, face, place } = renderStash([stashed(3, null), stashed(2, null), stashed(1, null)]);
  click(heap);
  click(face('Book 2'));
  expect(place.mock.calls).toEqual([[2, 'show']]);
  expect(heap.getAttribute('aria-expanded')).toBe('false');
});

it('closes only the book whose close button is pressed, and the column stays open', () => {
  const { heap, books, place } = renderStash([stashed(3, null), stashed(2, null), stashed(1, null)]);
  click(heap);
  click(books()[1]!.querySelector<HTMLButtonElement>('.asi-stash__close')!);
  expect(place.mock.calls).toEqual([[2, 'close']]);
  expect(heap.getAttribute('aria-expanded')).toBe('true');
});

it('closes the column on Escape and on a press outside, and brings nothing back', () => {
  const { heap, place } = renderStash([stashed(2, null), stashed(1, null)]);
  click(heap);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => { document.body.dispatchEvent(escape); });
  expect([heap.getAttribute('aria-expanded'), escape.defaultPrevented]).toEqual(['false', true]);
  click(heap);
  pointer(document.body, 'pointerdown');
  expect(heap.getAttribute('aria-expanded')).toBe('false');
  expect(place).not.toHaveBeenCalled();
});

it('peeks on hover, opens on a press, and lies still under the pointer once closed again', () => {
  const { stash, heap } = renderStash([stashed(2, null), stashed(1, null)]);
  pointer(stash, 'pointerover');
  expect(heap.dataset.state).toBe('peeking');
  click(heap);
  expect(heap.dataset.state).toBe('open');
  // The pointer never left: the closed stash stays closed until the pointer comes back.
  click(heap);
  expect(heap.dataset.state).toBe('closed');
  pointer(stash, 'pointerout', { relatedTarget: document.body });
  pointer(stash, 'pointerover', { relatedTarget: document.body });
  expect(heap.dataset.state).toBe('peeking');
});

it('takes a hover over a book in the column only once the pointer has moved since the column opened', () => {
  const { heap, cardsLayer } = renderStash([stashed(2, null), stashed(1, null)]);
  click(heap);
  expect(cardsLayer.hasAttribute('data-armed')).toBe(false);
  act(() => { document.dispatchEvent(new Event('pointermove')); });
  expect(cardsLayer.hasAttribute('data-armed')).toBe(true);
  click(heap);
  click(heap);
  expect(cardsLayer.hasAttribute('data-armed')).toBe(false);
});

it('peeks only as far right as its leftmost book needs to stay inside the view, by the stash\'s spacing from the view\'s edge', async () => {
  const peeked: number[][] = [];
  for (const edge of [0, 24]) {
    const { stash, books } = renderStash([stashed(4, null), stashed(3, null), stashed(2, null), stashed(1, null)]);
    // The stylesheet sets the stash's spacing from the view's left edge.
    stash.style.setProperty('--asi-stash-edge', `${edge}px`);
    pointer(stash, 'pointerover');
    await nextFrame();
    peeked.push(books().map((book) => Number(/translateX\((-?[\d.]+)px\)/.exec(book.style.transform)?.[1] ?? 0)));
    shown?.unmount();
    document.body.replaceChildren();
  }
  // Further from the view's edge, the peek needs less of a shift to the right.
  const wanted = [0, 24].map((edge) => [0, 1, 2, 3].map((index) => cardTarget(index, 4, 'peeking', 0, edge, 0).x));
  expect(wanted[0]).not.toEqual(wanted[1]);
  expect(peeked).toEqual(wanted);
});
