import '../setup/obsidianDom';
import '../../styles/main.scss';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import { Content } from '../../src/app/packages/components/asset-manager/components/Content';
import type { BookAsset } from '../../src/app/packages/components/asset-manager/types';
import { OBSIDIAN, libraryBook, props, shelved, sleep } from './bookGridHarness';

// The cards reach services that need Node; neither opening nor previewing happens here.
vi.mock('../../src/app/packages/components/asset-manager/hooks/useOpenAsset', () => ({
  useOpenAsset: () => (): Promise<void> => Promise.resolve(),
}));
vi.mock('../../src/app/packages/components/asset-manager/hooks/useAssetStatblockPreview', () => ({
  useAssetStatblockPreview: (): void => undefined,
}));
vi.mock('events', async () => import('eventemitter3'));

/** Layout rounds to fractions of a pixel. */
const SLACK = 0.5;

/**
 * The search of the books' text in the box Atlas hands its provider under the Books tab's books: it stands where a
 * section of Atlas's own would, as far from the content's top with no book named so as Atlas's first section stands,
 * and as far from the books over it as Atlas's sections stand from each other.
 */
describe('the box of a search of the books\' text in the asset manager\'s content', () => {
  const style = document.createElement('style');
  style.textContent = OBSIDIAN;
  let host: HTMLElement;
  let root: Root;
  let removeProvider: (() => void) | null = null;

  beforeEach(() => {
    document.head.append(style);
    host = document.createElement('div');
    host.className = 'atlas-vtt-plugin';
    host.style.cssText = 'position: relative; display: flex; flex-direction: column; width: 1000px; height: 640px; background: var(--background-primary)';
    document.body.append(host);
    root = createRoot(host);
    // A provider whose search shows a section header of Atlas's height in the box it is handed.
    const provider: BookProvider = {
      id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
      subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
      search: (_query, _collection, box) => {
        box.replaceChildren(Object.assign(document.createElement('div'), { className: 'text-search-head', style: 'height: 24px' }));
        return () => box.replaceChildren();
      },
    };
    removeProvider = bookProvider.set(provider);
  });

  afterEach(() => {
    root.unmount();
    removeProvider?.();
    host.remove();
    style.remove();
  });

  const show = (books: BookAsset[]): void => flushSync(() => root.render(React.createElement(Content, { ...props(shelved(books)), textQuery: 'druid' })));
  const topOf = (selector: string): number => host.querySelector(selector)?.getBoundingClientRect().top ?? NaN;

  it('stands at the content\'s top where no book\'s name holds the search, as Atlas\'s first section would', async () => {
    show([]);
    await expect.poll(() => host.querySelector('.text-search-head')).not.toBeNull();
    await sleep(300);
    const content = host.querySelector<HTMLElement>('.atlas-asset-manager-content');
    if (!content) throw new Error('no content');
    const padding = parseFloat(getComputedStyle(content).paddingTop);
    expect(topOf('.text-search-head') - content.getBoundingClientRect().top).toBeCloseTo(padding, 0);
  });

  it('stands as far below the books whose names hold the search as Atlas\'s sections stand from each other', async () => {
    show(Array.from({ length: 2 }, (_, index) => libraryBook(index)));
    await expect.poll(() => host.querySelectorAll('.atlas-asset-grid-virtual .atlas-asset-card').length).toBe(2);
    await sleep(400);
    const sections = host.querySelector<HTMLElement>('.atlas-content-sections');
    const grid = host.querySelector<HTMLElement>('.atlas-asset-grid-virtual');
    if (!sections || !grid) throw new Error('no grid');
    const gap = parseFloat(getComputedStyle(sections).rowGap);
    expect(Math.abs(topOf('.text-search-head') - grid.getBoundingClientRect().bottom - gap)).toBeLessThanOrEqual(SLACK);
  });
});
