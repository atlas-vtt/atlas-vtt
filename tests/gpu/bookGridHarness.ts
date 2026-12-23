import { App } from 'obsidian';
import type { ContentProps } from '../../src/app/packages/components/asset-manager/components/Content';
import type { BookAsset } from '../../src/app/packages/components/asset-manager/types';
import { addingCardId } from '../../src/app/packages/components/asset-manager/utils/bookCards';
import { coverShape, DEFAULT_COVER, heightShare, type CoverShape } from '../../src/app/packages/components/asset-manager/utils/coverFormats';

/** Books in the asset grid for the browser tests of its motion: cards, covers, the content pane's props and frame sampling. */

/** The Obsidian variables the asset manager's sizes and colours come from, at their default values. */
export const OBSIDIAN = `
  body { margin: 0; --input-height: 30px; --font-ui-small: 13px; --font-ui-smaller: 12px; --font-ui-medium: 15px; --font-medium: 500;
    --radius-s: 4px; --radius-m: 8px; --radius-l: 12px; --radius-xl: 16px; --font-interface: sans-serif; --line-height-tight: 1.3;
    --background-primary: #1e1e1e; --background-secondary: #262626; --text-normal: #dadada; --text-muted: #b3b3b3; --text-faint: #666;
    --interactive-accent: #7f6df2; }
`;
export const A5 = coverShape(1, Math.SQRT2);
const noop = (): void => undefined;

/** A cover picture of `shape`, drawn here, so it loads and decodes as a cover file does, without the network. */
export function coverPicture(shape: CoverShape, hue: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 300;
  canvas.height = Math.round(300 * heightShare(shape));
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, `hsl(${hue} 60% 55%)`);
  gradient.addColorStop(1, `hsl(${hue + 40} 55% 25%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

const LETTER_PICTURE = coverPicture(DEFAULT_COVER, 200);

export function libraryBook(index: number): BookAsset {
  return {
    id: `book-${index}`, name: `Book ${index}`, type: 'books', thumbnailUrl: LETTER_PICTURE, tags: [], folderId: null, modifiedAt: 100 - index,
    status: null, cover: DEFAULT_COVER, shelf: heightShare(DEFAULT_COVER),
  };
}

export function addingBook(key: string, progress: number | null, cover: CoverShape = DEFAULT_COVER): BookAsset {
  return {
    id: addingCardId(key), name: `Adding ${key}`, type: 'books', thumbnailUrl: '', tags: [], folderId: null, modifiedAt: Number.MAX_SAFE_INTEGER,
    status: null, cover, shelf: heightShare(cover), adding: { progress },
  };
}

/** Every card in the same shelf, as `useBookCards` gives them. */
export function shelved(books: BookAsset[]): BookAsset[] {
  const shelf = Math.max(...books.map((book) => heightShare(book.cover)));
  return books.map((book) => ({ ...book, shelf }));
}

export function props(assets: BookAsset[]): ContentProps {
  return {
    activeTab: 'books', assets, folders: [], selectedAssetIds: [], selectedFolderIds: [], selectedFolderId: null, folderDepth: 0,
    refinement: '', loading: false, showSkeleton: false, assetCount: null,
    onAssetSelect: noop, onAssetContextMenu: noop, onFolderSelection: noop, onFolderContextMenu: noop, onFolderDoubleClick: noop,
    onContentContextMenu: noop, onClearSelection: noop, onClose: noop,
    collapsedSections: { folders: false, assets: false }, setCollapsedSections: noop,
    draggedItems: null, setDraggedItems: noop, dropTarget: null, setDropTarget: noop, onDrop: noop,
    view: null, app: new App(), assetService: null, spawnCounts: {}, onSpawnCountChange: noop,
    scrollKey: 'books', scrollMemory: { scrollTopOf: () => 0, setScrollTop: noop },
  };
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface Box { left: number; top: number; right: number; bottom: number }

export const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

/** Runs `sample` on every frame until stopped. */
export function everyFrame<T>(sample: () => T): { frames: T[]; stop: () => void } {
  const frames: T[] = [];
  let running = true;
  const tick = (): void => {
    if (!running) return;
    frames.push(sample());
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { frames, stop: () => { running = false; } };
}

export const cellOf = (host: HTMLElement, id: string): HTMLElement | null => host.querySelector<HTMLElement>(`.atlas-asset-card[data-asset-id="${id}"]`)?.closest('.atlas-asset-grid-cell') ?? null;
