import '../setup/obsidianDom';
import '../../styles/main.scss';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cdp } from 'vitest/browser';
import { Content } from '../../src/app/packages/components/asset-manager/components/Content';
import type { BookAsset } from '../../src/app/packages/components/asset-manager/types';
import { OBSIDIAN, addingBook, boxOf, everyFrame, libraryBook, props, shelved, sleep, type Box } from './bookGridHarness';

// The cards reach services that need Node; neither opening nor previewing happens here.
vi.mock('../../src/app/packages/components/asset-manager/hooks/useOpenAsset', () => ({
  useOpenAsset: () => (): Promise<void> => Promise.resolve(),
}));
vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetStatblockPreview', () => ({
  useAssetStatblockPreview: (): void => undefined,
}));
vi.mock('events', async () => import('eventemitter3'));

const reduceMotion = (reduce: boolean): Promise<unknown> =>
  cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });

interface CardFrame {
  id: string;
  adding: boolean;
  box: Box;
  opacity: number;
  /** The cell's place in the stacking order: its layer, then its place among its siblings. */
  layer: number;
  order: number;
}

/** Every mounted card, and the placeholders of rows not mounted, as the screen shows them in one frame. */
function frameOf(host: HTMLElement): { cards: CardFrame[]; placeholders: Box[] } {
  const cells = [...host.querySelectorAll<HTMLElement>('.atlas-asset-grid-virtual .atlas-asset-grid-cell')];
  return {
    cards: cells.map((cell, order) => {
      const card = cell.querySelector<HTMLElement>('.atlas-asset-card')!;
      return {
        id: card.dataset.assetId ?? '',
        adding: card.classList.contains('atlas-asset-card--adding'),
        box: boxOf(card),
        opacity: Number(getComputedStyle(cell).opacity),
        layer: Number(getComputedStyle(cell).zIndex) || 0,
        order,
      };
    }),
    placeholders: [...host.querySelectorAll('.atlas-asset-grid-rest')].map(boxOf),
  };
}

const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const above = (a: CardFrame, b: CardFrame): boolean => a.layer > b.layer || (a.layer === b.layer && a.order > b.order);
const SEEN = 0.02;

describe('the asset grid as books are added', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN;
  let host: HTMLElement;
  let root: Root;
  const show = (books: BookAsset[]): void => flushSync(() => root.render(React.createElement(Content, props(shelved(books)))));

  beforeEach(async () => {
    document.head.append(style);
    host = document.createElement('div');
    host.className = 'atlas-vtt-plugin';
    // Four book columns.
    host.style.cssText = 'position: relative; width: 860px; height: 700px; background: var(--background-primary)';
    document.body.append(host);
    root = createRoot(host);
    await reduceMotion(false);
  });

  afterEach(async () => {
    root.unmount();
    host.remove();
    style.remove();
    await reduceMotion(false);
  });

  async function library(count: number): Promise<BookAsset[]> {
    const books = Array.from({ length: count }, (_, index) => libraryBook(index));
    show(books);
    await expect.poll(() => host.querySelectorAll('.atlas-asset-grid-virtual .atlas-asset-card').length).toBe(count);
    await sleep(500);
    return books;
  }

  /** Where each card stood at rest before the change, and where after. */
  const restingBoxes = (): Map<string, Box> => new Map(frameOf(host).cards.map((card) => [card.id, card.box]));

  it('drops five onto four: no placeholder stands among the cards, and every card is a card from its first frame', async () => {
    const books = await library(4);
    const recording = everyFrame(() => frameOf(host));
    show([...['k1', 'k2', 'k3', 'k4', 'k5'].map((key) => addingBook(key, null)), ...books]);
    await sleep(900);
    recording.stop();
    const grid = boxOf(host.querySelector('.atlas-asset-grid-virtual')!);
    for (const [index, frame] of recording.frames.entries()) {
      expect(frame.placeholders.filter((rest) => overlap(rest, grid) > 1), `frame ${index}: a placeholder among the cards`).toEqual([]);
    }
    // All nine are mounted from the first frame after the drop on.
    expect(recording.frames.slice(1).every((frame) => frame.cards.length === 9)).toBe(true);
  });

  it('fades a book that changes row out at its old cell and in at its new one, below the cards it meets, never across them', async () => {
    const books = await library(6);
    const before = restingBoxes();
    const recording = everyFrame(() => frameOf(host));
    show([addingBook('k1', null), ...books]);
    await sleep(900);
    recording.stop();
    const after = restingBoxes();
    const sameBox = (a: Box, b: Box | undefined): boolean => b !== undefined && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1;
    const changers = books.filter((book) => Math.abs(before.get(book.id)!.top - after.get(book.id)!.top) > 1).map((book) => book.id);
    // Four columns: the fourth book goes to the next row.
    expect(changers).toEqual(['book-3']);
    for (const [index, frame] of recording.frames.entries()) {
      for (const card of frame.cards.filter((each) => changers.includes(each.id) && each.opacity > SEEN)) {
        expect(sameBox(card.box, before.get(card.id)) || sameBox(card.box, after.get(card.id)), `frame ${index}: ${card.id} between its cells`).toBe(true);
        for (const other of frame.cards.filter((each) => each !== card && each.opacity > SEEN && overlap(each.box, card.box) > 1)) {
          expect(above(card, other), `frame ${index}: ${card.id} over ${other.id}`).toBe(false);
        }
      }
    }
    // Those that stay in their row still glide: some frame shows one between its cells.
    const glided = recording.frames.some((frame) => frame.cards.some((card) => card.id === 'book-0' && !sameBox(card.box, before.get(card.id)) && !sameBox(card.box, after.get(card.id))));
    expect(glided).toBe(true);
  });

  it('under reduced motion, switched on while the grid is open, puts every card at its new cell at once, and only fades', async () => {
    const books = await library(6);
    await reduceMotion(true);
    await sleep(50);
    const before = restingBoxes();
    const recording = everyFrame(() => frameOf(host));
    show([addingBook('k1', null), ...books]);
    await sleep(700);
    recording.stop();
    const after = restingBoxes();
    for (const book of books) {
      const tops = new Set(recording.frames.flatMap((frame) => frame.cards.filter((card) => card.id === book.id).map((card) => `${Math.round(card.box.left)},${Math.round(card.box.top)},${Math.round(card.box.right - card.box.left)}`)));
      const ends = new Set([before.get(book.id)!, after.get(book.id)!].map((box) => `${Math.round(box.left)},${Math.round(box.top)},${Math.round(box.right - box.left)}`));
      expect([...tops].filter((place) => !ends.has(place)), `${book.id} between its cells`).toEqual([]);
    }
    const added = recording.frames.flatMap((frame) => frame.cards.filter((card) => card.adding).map((card) => Math.round(card.box.right - card.box.left)));
    expect(new Set(added).size, 'the added card grows').toBe(1);
  });
});
