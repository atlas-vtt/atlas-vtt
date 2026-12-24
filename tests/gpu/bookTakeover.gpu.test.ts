import '../setup/obsidianDom';
import '../../styles/main.scss';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Content } from '../../src/app/packages/components/asset-manager/components/Content';
import type { BookAsset } from '../../src/app/packages/components/asset-manager/types';
import { addingCardId } from '../../src/app/packages/components/asset-manager/utils/bookCards';
import { A5, OBSIDIAN, addingBook, boxOf, cellOf, coverPicture, everyFrame, libraryBook, props, shelved, sleep, type Box } from './bookGridHarness';

// The cards reach services that need Node; neither opening nor previewing happens here.
vi.mock('../../src/app/packages/components/asset-manager/hooks/useOpenAsset', () => ({
  useOpenAsset: () => (): Promise<void> => Promise.resolve(),
}));
vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetStatblockPreview', () => ({
  useAssetStatblockPreview: (): void => undefined,
}));
vi.mock('events', async () => import('eventemitter3'));

describe('a book taking the place of its add', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN;
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    document.head.append(style);
    host = document.createElement('div');
    host.className = 'atlas-vtt-plugin';
    host.style.cssText = 'position: relative; width: 1000px; height: 640px; background: var(--background-primary)';
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    root.unmount();
    host.remove();
    style.remove();
  });

  it('grows the add once into its cover\'s shape, then shows the cover with no empty frame and no jump', async () => {
    const library = Array.from({ length: 7 }, (_, index) => libraryBook(index));
    const show = (books: BookAsset[]): void => flushSync(() => root.render(React.createElement(Content, props(shelved(books)))));
    show(library);
    await expect.poll(() => host.querySelectorAll('.atlas-asset-grid-virtual .atlas-asset-card').length).toBe(7);
    await sleep(400);

    const add = addingCardId('k1');
    const real = { ...libraryBook(99), id: 'b1', name: 'Adding k1', thumbnailUrl: coverPicture(A5, 20), cover: A5, cellKey: add, modifiedAt: 1000 };
    const below = (): HTMLElement | null => cellOf(host, 'book-5');
    const recording = everyFrame(() => {
      const cell = cellOf(host, add) ?? cellOf(host, 'b1');
      const card = cell?.querySelector<HTMLElement>('.atlas-asset-card');
      const thumb = card?.querySelector<HTMLElement>('.atlas-asset-card-thumb');
      const image = thumb?.querySelector<HTMLImageElement>('img[data-shown]');
      const held = thumb?.querySelector<HTMLElement>('.atlas-image-placeholder-held');
      const name = thumb?.querySelector<HTMLElement>('.atlas-asset-book-placeholder__name');
      const nameShown = !!name?.textContent && (!held || getComputedStyle(held).opacity === '1');
      return {
        real: card?.getAttribute('data-asset-id') === 'b1',
        cellHeight: cell?.offsetHeight ?? 0,
        cover: thumb ? boxOf(thumb) : null,
        empty: !nameShown && !(image && Number(getComputedStyle(image).opacity) > 0.99),
        belowTop: below() ? boxOf(below()!).top : null,
      };
    });
    // Chosen: the card stands at once; its PDF opens; the provider gives the cover's shape; the book arrives.
    show([addingBook('k1', null), ...library]);
    await sleep(150);
    show([addingBook('k1', 0.3), ...library]);
    await sleep(150);
    show([addingBook('k1', 0.6, A5), ...library]);
    await sleep(500);
    show([real, ...library]);
    await sleep(900);
    recording.stop();
    const { frames } = recording;

    const mounted = frames.filter((frame) => frame.cover !== null);
    expect(mounted.length).toBeGreaterThan(60);
    expect(mounted.filter((frame) => frame.empty), 'frames with an empty cover').toEqual([]);

    // The cell grows once, while the add is still a skeleton: never shrinks, and is still once the book shows.
    const heights = mounted.map((frame) => frame.cellHeight);
    for (let index = 1; index < heights.length; index++) expect(heights[index]).toBeGreaterThanOrEqual(heights[index - 1]! - 0.5);
    expect(heights.at(-1)! - heights[0]!).toBeGreaterThan(10);
    const firstReal = mounted.findIndex((frame) => frame.real);
    expect(firstReal).toBeGreaterThan(0);
    expect(new Set(heights.slice(firstReal - 1)).size, 'the cell\'s height after the book shows').toBe(1);
    for (const frame of mounted.slice(firstReal)) expect(frame.cover).toEqual(mounted[firstReal - 1]!.cover);

    // Every move is a glide: neither edge of the cover nor the row below moves more than a few pixels between two frames.
    const steps = (values: number[]): number => Math.max(0, ...values.slice(1).map((value, index) => Math.abs(value - values[index]!)));
    expect(steps(mounted.map((frame) => frame.cover!.top))).toBeLessThan(8);
    expect(steps(mounted.map((frame) => frame.cover!.bottom))).toBeLessThan(8);
    expect(steps(mounted.flatMap((frame) => (frame.belowTop === null ? [] : [frame.belowTop])))).toBeLessThan(8);
    // And the row below made room for the grown cover.
    expect(mounted.at(-1)!.cover!.bottom).toBeLessThan(mounted.at(-1)!.belowTop!);
  });

  it('enters three adds above the books gliding out of their cells', async () => {
    const library = Array.from({ length: 6 }, (_, index) => libraryBook(index));
    const show = (books: BookAsset[]): void => flushSync(() => root.render(React.createElement(Content, props(shelved(books)))));
    show(library);
    await expect.poll(() => host.querySelectorAll('.atlas-asset-grid-virtual .atlas-asset-card').length).toBe(6);
    await sleep(400);

    const adds = ['k1', 'k2', 'k3'].map((key) => addingBook(key, null));
    const layered = (cell: HTMLElement): number => Number(getComputedStyle(cell).zIndex) || 0;
    const recording = everyFrame(() => {
      const cells = [...host.querySelectorAll<HTMLElement>('.atlas-asset-grid-virtual .atlas-asset-grid-cell')];
      return cells.map((cell, order) => ({
        adding: cell.querySelector('.atlas-asset-card--adding') !== null,
        box: boxOf(cell.querySelector('.atlas-asset-card')!),
        layer: layered(cell),
        order,
      }));
    });
    show([...adds, ...library]);
    await sleep(900);
    recording.stop();

    const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const above = (a: { layer: number; order: number }, b: { layer: number; order: number }): boolean => a.layer > b.layer || (a.layer === b.layer && a.order > b.order);
    let overlaps = 0;
    for (const [index, frame] of recording.frames.entries()) {
      for (const book of frame.filter((cell) => !cell.adding)) {
        for (const add of frame.filter((cell) => cell.adding)) {
          if (overlap(book.box, add.box) < 1) continue;
          overlaps++;
          expect(above(book, add), `frame ${index}: a book drawn over an add`).toBe(false);
        }
      }
    }
    // The books did glide past the adds, so the frames above tested something.
    expect(overlaps).toBeGreaterThan(0);
    // At rest every cell is on one layer again, so the next change starts from it.
    expect(new Set(recording.frames.at(-1)!.map((cell) => cell.layer))).toEqual(new Set([1]));
  });
});
