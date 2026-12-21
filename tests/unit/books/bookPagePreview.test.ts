// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { WorkspaceLeaf } from 'obsidian';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider, PageShown, StashPageRequest } from '../../../src/app/api/apiBookTypes';
import {
  DEFAULT_PAGE_ASPECT,
  fitPageSizeToAspect,
  initialPagePreviewSize,
  MIN_PAGE_WIDTH,
  PAGE_EDGE_GAP,
  wheelZoomFactor,
  zoomPagePreviewLayout,
} from '../../../src/app/services/bookPagePreviewLayout';
import { ownsPagePreviewHotkey, pagePreviewHotkey } from '../../../src/app/services/bookPagePreviewStash';
import { NotePreviewUIManager } from '../../../src/app/services/NotePreviewUIManager';
import { createUILayers } from '../../../src/app/services/uiLayers';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import type { BookPageLink } from '../../../src/app/types/pinLinkTypes';
import type { NotePin } from '../../../src/app/types';
import { EventEmitter } from '../../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { installPointerEvents, pointerEvent } from '../../helpers/pointerEvents';

const VIEW_ID = 'book-page-preview-test';
const LINK: BookPageLink = { kind: 'book-page', book: 'sha-guide', page: 12 };

describe('book page preview sizing and zoom clamping', () => {
  it('fits initial size and reshapes to page aspect within map view bounds', () => {
    const bounds = { width: 1000, height: 700 };
    const start = initialPagePreviewSize(bounds, DEFAULT_PAGE_ASPECT);
    expect(start.width).toBeGreaterThanOrEqual(MIN_PAGE_WIDTH);
    expect(start.height).toBeLessThanOrEqual(bounds.height - 2 * PAGE_EDGE_GAP);

    const wide = fitPageSizeToAspect({ left: 850, top: 20, width: 300, height: 400 }, bounds, 1.5);
    expect(wide.width / wide.height).toBeCloseTo(1.5, 1);
    expect(wide.left + wide.width).toBeLessThanOrEqual(bounds.width - PAGE_EDGE_GAP);
    expect(wide.top + wide.height).toBeLessThanOrEqual(bounds.height - PAGE_EDGE_GAP);
  });

  it('zooms larger and smaller on wheel while clamping inside the map view', () => {
    const bounds = { width: 800, height: 600 };
    const aspect = 0.75;
    const base = { left: 200, top: 100, width: 300, height: 400 };
    const grow = wheelZoomFactor({ deltaY: -120, deltaMode: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 }, 400);
    const shrink = wheelZoomFactor({ deltaY: 120, deltaMode: 0, DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 }, 400);
    expect(grow).toBeGreaterThan(1);
    expect(shrink).toBeLessThan(1);

    const bigger = zoomPagePreviewLayout(base, bounds, aspect, grow, { x: 350, y: 300 });
    expect(bigger.width).toBeGreaterThan(base.width);
    expect(bigger.height).toBeGreaterThan(base.height);

    const maxZoomed = zoomPagePreviewLayout(base, bounds, aspect, 100, { x: 350, y: 300 });
    expect(maxZoomed.width).toBeLessThanOrEqual(bounds.width - 2 * PAGE_EDGE_GAP);
    expect(maxZoomed.height).toBeLessThanOrEqual(bounds.height - 2 * PAGE_EDGE_GAP);
    expect(maxZoomed.left).toBeGreaterThanOrEqual(PAGE_EDGE_GAP);
    expect(maxZoomed.top).toBeGreaterThanOrEqual(PAGE_EDGE_GAP);

    const minZoomed = zoomPagePreviewLayout(base, bounds, aspect, 0.01, { x: 350, y: 300 });
    expect(minZoomed.width).toBeGreaterThanOrEqual(MIN_PAGE_WIDTH);
    expect(minZoomed.width / minZoomed.height).toBeCloseTo(aspect, 1);
  });
});

interface PreviewHarness {
  app: ReturnType<typeof createInMemoryApp>['app'];
  store: ViewAtlasStore;
  eventBus: EventEmitter;
  manager: NotePreviewUIManager;
  atlasLeaf: WorkspaceLeaf;
  leafRoot: HTMLElement;
  pin: NotePin;
}

function setBox(el: HTMLElement, box: { left: number; top: number; width: number; height: number }): void {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, get: () => parseFloat(el.style.left) || box.left });
  Object.defineProperty(el, 'offsetTop', { configurable: true, get: () => parseFloat(el.style.top) || box.top });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => parseFloat(el.style.width) || box.width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => parseFloat(el.style.height) || box.height });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => box.height });
  el.getBoundingClientRect = () => ({
    left: parseFloat(el.style.left) || box.left,
    top: parseFloat(el.style.top) || box.top,
    width: parseFloat(el.style.width) || box.width,
    height: parseFloat(el.style.height) || box.height,
    right: (parseFloat(el.style.left) || box.left) + (parseFloat(el.style.width) || box.width),
    bottom: (parseFloat(el.style.top) || box.top) + (parseFloat(el.style.height) || box.height),
    x: parseFloat(el.style.left) || box.left,
    y: parseFloat(el.style.top) || box.top,
    toJSON: () => ({}),
  });
}

function createHarness(): PreviewHarness {
  const { app } = createInMemoryApp();
  const leafRoot = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  setBox(leafRoot, { left: 0, top: 0, width: 1000, height: 700 });
  const viewContainer = leafRoot.createDiv();
  createUILayers(viewContainer);
  const atlasLeaf = new WorkspaceLeaf();
  atlasLeaf.view = { viewId: VIEW_ID, containerEl: viewContainer, getViewType: () => 'atlas-vtt' };
  Object.assign(app.workspace, {
    getLeavesOfType: vi.fn((type: string) => (type === 'atlas-vtt' ? [atlasLeaf] : [])),
    getActiveViewOfType: vi.fn(() => null),
  });

  const store = createViewAtlasStore(app, VIEW_ID);
  const pinId = store.getState().addNotePin(100, 120, '', 'book', { link: LINK });
  const pin = store.getState().objects.pins[pinId]!;
  const eventBus = new EventEmitter();
  const manager = new NotePreviewUIManager(app, eventBus, store, VIEW_ID);
  manager.setViewElement(viewContainer);
  return { app, store, eventBus, manager, atlasLeaf, leafRoot, pin };
}

function makeProvider(overrides: Partial<BookProvider> = {}): BookProvider {
  return {
    id: 'test-books',
    open: vi.fn(),
    openAt: vi.fn(),
    showPage: vi.fn(() => () => undefined),
    add: vi.fn(),
    drop: vi.fn(),
    status: vi.fn(() => null),
    subscribe: vi.fn(() => () => undefined),
    forget: vi.fn(async () => undefined),
    collectionChanged: vi.fn(),
    ...overrides,
  };
}

describe('BookPagePreviewWindow lifecycle in NotePreviewUIManager', () => {
  beforeEach(() => {
    installPointerEvents();
  });

  afterEach(() => {
    bookProvider.clear();
    document.body.empty();
  });

  it('opens on Mod hover, removes on Mod release, pins, unpins away without Mod, and stays when unpinned with Mod held', async () => {
    const harness = createHarness();
    const removePage = vi.fn();
    let callbacks: PageShown | null = null;
    const openAt = vi.fn();
    const showPage = vi.fn((_bookId: string, _subpath: string, _host: HTMLElement, shown: PageShown) => {
      callbacks = shown;
      return removePage;
    });
    bookProvider.set(makeProvider({ showPage, openAt }));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 200, screenY: 200, sourceLeaf: harness.atlasLeaf });
    });

    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    setBox(win, { left: 212, top: 212, width: 310, height: 400 });
    expect(showPage).toHaveBeenCalledWith('sha-guide', 'page=12', expect.any(HTMLElement), expect.any(Object));
    expect(win.classList.contains('is-drawn')).toBe(false);
    await act(async () => {
      callbacks!.sized(0.8);
      callbacks!.drawn();
    });
    expect(win.classList.contains('is-drawn')).toBe(true);

    const openBtn = await waitFor(() => {
      const btn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__open-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    const pinBtn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__pin-btn')!;
    expect(win.querySelector('.atlas-note-preview-close-btn')).toBeNull();
    expect(pinBtn.getAttribute('aria-label')).toBe('Pin page');

    // Pin it, then release Ctrl: it stays open and is saved in pinnedNotePreviews.
    await act(async () => { pinBtn.click(); });
    expect(win.classList.contains('is-pinned')).toBe(true);
    expect(pinBtn.getAttribute('aria-label')).toBe('Unpin page');
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toMatchObject({ anchorId: harness.pin.id, kind: 'book-page' });

    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    expect(document.querySelector('.atlas-page-preview-window')).toBe(win);

    // Unpin while Mod is held: stays open until Mod is released.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => { pinBtn.click(); });
    expect(win.classList.contains('is-pinned')).toBe(false);
    expect(pinBtn.getAttribute('aria-label')).toBe('Pin page');
    expect(document.querySelector('.atlas-page-preview-window')).toBe(win);
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();

    // Pin again, release Mod, then unpin without Mod: disappears immediately and calls provider remover.
    await act(async () => { pinBtn.click(); });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    await act(async () => { pinBtn.click(); });
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(removePage).toHaveBeenCalledTimes(1);

    // Re-open, pin, then click Open in book: opens the book, unpins, and closes the pinned preview.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 200, screenY: 200, sourceLeaf: harness.atlasLeaf });
    });
    const reopened = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    setBox(reopened, { left: 212, top: 212, width: 310, height: 400 });
    const pinAgain = await waitFor(() => {
      const btn = reopened.querySelector<HTMLButtonElement>('.atlas-page-preview__pin-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    const openAgain = reopened.querySelector<HTMLButtonElement>('.atlas-page-preview__open-btn')!;
    await act(async () => { pinAgain.click(); });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeDefined();

    await act(async () => { openAgain.click(); });
    expect(openAt).toHaveBeenCalledWith('sha-guide', 'page=12');
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();
    expect(removePage).toHaveBeenCalledTimes(2);
    expect(openBtn).not.toBeNull();

    harness.manager.destroy();
  });

  it('closes a pinned preview and forgets it when its pin is removed, and restores pinned previews on map-loaded', async () => {
    const harness = createHarness();
    const removePage = vi.fn();
    bookProvider.set(makeProvider({ showPage: vi.fn(() => removePage) }));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 150, screenY: 150, sourceLeaf: harness.atlasLeaf });
    });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    setBox(win, { left: 162, top: 162, width: 300, height: 400 });
    const pinBtn = await waitFor(() => {
      const btn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__pin-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    await act(async () => { pinBtn.click(); });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));

    // Reloading the map restores the pinned preview from state.
    await act(async () => {
      harness.eventBus.emit('map-unloading');
      harness.eventBus.emit('map-loaded');
    });
    const restored = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(restored.classList.contains('is-pinned')).toBe(true);

    // Deleting the pin closes the preview and drops its saved entry.
    harness.store.getState().removeObjects([harness.pin.id]);
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();
    expect(removePage).toHaveBeenCalled();

    harness.manager.destroy();
  });

  it('shows unavailable copy and no Open in book button when no book provider is registered', async () => {
    const harness = createHarness();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 150, screenY: 150, sourceLeaf: harness.atlasLeaf });
    });

    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(win.classList.contains('is-unavailable')).toBe(true);
    expect(win.querySelector('.atlas-page-preview__unavailable')?.textContent).toBe('This page can’t be shown');
    await waitFor(() => expect(win.querySelector('.atlas-page-preview__pin-btn')).not.toBeNull());
    expect(win.querySelector('.atlas-page-preview__open-btn')).toBeNull();
    expect(win.querySelector('.atlas-page-preview__stash-btn')).toBeNull();

    harness.manager.destroy();
  });

  it('shows Stash only when pinned and provider supports stashPage, stashes/restores/closes cleanly, and handles M/W hotkeys', async () => {
    const harness = createHarness();
    const removeStash = vi.fn();
    let lastRequest: StashPageRequest | null = null;
    const stashPage = vi.fn((req: StashPageRequest) => {
      lastRequest = req;
      return removeStash;
    });
    const removePage = vi.fn();
    bookProvider.set(makeProvider({ showPage: vi.fn(() => removePage), stashPage }));
    harness.store.getState().patchObject('pins', harness.pin.id, { name: 'Goblin Ambush' });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 200, screenY: 200, sourceLeaf: harness.atlasLeaf });
    });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    setBox(win, { left: 212, top: 212, width: 310, height: 400 });

    const pinBtn = await waitFor(() => {
      const btn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__pin-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    // Unpinned: no Stash button; M and W do nothing.
    expect(win.querySelector('.atlas-page-preview__stash-btn')).toBeNull();
    win.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
    expect(stashPage).not.toHaveBeenCalled();

    // Pin: Stash button appears beside Open in book and Unpin page, window receives focus.
    await act(async () => { pinBtn.click(); });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    const stashBtn = await waitFor(() => {
      const btn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__stash-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    expect(stashBtn.getAttribute('aria-label')).toBe('Stash (M)');
    expect(document.activeElement).toBe(win);

    // Modifier + M and text-input M/W are ignored.
    win.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', ctrlKey: true, bubbles: true, cancelable: true }));
    const input = win.createEl('input');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true }));
    input.remove();
    expect(stashPage).not.toHaveBeenCalled();
    expect(document.querySelector('.atlas-page-preview-window')).toBe(win);

    // Bare M stashes, stops propagation & prevents default so map hotkeys never run.
    const mapHeard = vi.fn();
    window.addEventListener('keydown', mapHeard);
    const mEvent = new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true });
    await act(async () => { win.dispatchEvent(mEvent); });
    window.removeEventListener('keydown', mapHeard);
    expect(mEvent.defaultPrevented).toBe(true);
    expect(mapHeard).not.toHaveBeenCalled();
    expect(stashPage).toHaveBeenCalledTimes(1);
    expect(lastRequest?.bookId).toBe('sha-guide');
    expect(lastRequest?.label).toBe('Goblin Ambush');
    expect(win.classList.contains('is-stashed')).toBe(true);
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toMatchObject({ anchorId: harness.pin.id, kind: 'book-page', stashed: true });

    // Clicking the stash card (onShow) restores the preview in place and focuses it.
    await act(async () => { lastRequest!.onShow(); });
    expect(win.classList.contains('is-stashed')).toBe(false);
    expect(document.activeElement).toBe(win);
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).not.toHaveProperty('stashed');

    // Stash button also stashes, and Mod-hovering the pin unstashes it cleanly.
    await act(async () => { stashBtn.click(); });
    expect(win.classList.contains('is-stashed')).toBe(true);
    expect(stashPage).toHaveBeenCalledTimes(2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    await act(async () => {
      harness.eventBus.emit('pin-hover-preview', { pin: harness.pin, screenX: 200, screenY: 200, sourceLeaf: harness.atlasLeaf });
    });
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    expect(win.classList.contains('is-stashed')).toBe(false);
    expect(removeStash).toHaveBeenCalledTimes(1);

    // Pressing W closes & unpins without propagating to map hotkeys.
    const mapHeardW = vi.fn();
    window.addEventListener('keydown', mapHeardW);
    const wEvent = new KeyboardEvent('keydown', { key: 'w', bubbles: true, cancelable: true });
    await act(async () => { win.dispatchEvent(wEvent); });
    window.removeEventListener('keydown', mapHeardW);
    expect(wEvent.defaultPrevented).toBe(true);
    expect(mapHeardW).not.toHaveBeenCalled();
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();
    expect(removePage).toHaveBeenCalledTimes(1);

    harness.manager.destroy();
  });

  it('restores a stashed pinned preview into the stash on map-loaded, closes via stash onClose, and cleans up on destroy', async () => {
    const harness = createHarness();
    const removers: ReturnType<typeof vi.fn>[] = [];
    let lastRequest: StashPageRequest | null = null;
    const stashPage = vi.fn((req: StashPageRequest) => {
      lastRequest = req;
      const remove = vi.fn();
      removers.push(remove);
      return remove;
    });
    bookProvider.set(makeProvider({ stashPage }));
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id,
      kind: 'book-page',
      left: 120,
      top: 140,
      width: 300,
      height: 400,
      stashed: true,
    });

    await act(async () => {
      harness.eventBus.emit('map-loaded');
    });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(win.classList.contains('is-stashed')).toBe(true);
    expect(stashPage).toHaveBeenCalledTimes(1);

    // Destroying manager cleans up the active stash card without dropping saved state.
    harness.manager.destroy();
    expect(removers[0]).toHaveBeenCalledTimes(1);
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toMatchObject({ stashed: true });

    // Re-loading on a new manager and firing stash onClose closes & unpins it.
    const eventBus2 = new EventEmitter();
    const manager2 = new NotePreviewUIManager(harness.app, eventBus2, harness.store, VIEW_ID);
    manager2.setViewElement(harness.leafRoot.firstElementChild as HTMLElement);
    await act(async () => { eventBus2.emit('map-loaded'); });
    expect(stashPage).toHaveBeenCalledTimes(2);
    await act(async () => { lastRequest!.onClose(); });
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();

    // Restoring a stashed pinned preview when provider lacks stashPage keeps it visible.
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id,
      kind: 'book-page',
      left: 120,
      top: 140,
      width: 300,
      height: 400,
      stashed: true,
    });
    bookProvider.set(makeProvider());
    await act(async () => { eventBus2.emit('map-loaded'); });
    const visible = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(visible.classList.contains('is-stashed')).toBe(false);
    expect(visible.querySelector('.atlas-page-preview__stash-btn')).toBeNull();
    manager2.destroy();
  });

  it('recovers restored pinned previews when bookProvider registers after map-loaded and preserves their saved position', async () => {
    const harness = createHarness();
    // Simulate Obsidian startup: map-loaded fires before Atlas Books registers its provider, while leaf is temporarily narrow.
    Object.defineProperty(harness.leafRoot, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(harness.leafRoot, 'clientHeight', { value: 500, configurable: true });
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id,
      kind: 'book-page',
      left: 820,
      top: 240,
      width: 320,
      height: 420,
    });

    await act(async () => { harness.eventBus.emit('map-loaded'); });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(win.classList.contains('is-unavailable')).toBe(true);

    // Atlas Books registers its provider afterwards and reports page size & drawn state.
    const showPage = vi.fn((_bookId, _subpath, _host, shown) => {
      shown.sized(0.75);
      shown.drawn();
      return vi.fn();
    });
    const stashPage = vi.fn(() => vi.fn());
    await act(async () => {
      bookProvider.set(makeProvider({ showPage, stashPage }));
    });
    expect(showPage).toHaveBeenCalledTimes(1);
    expect(win.classList.contains('is-unavailable')).toBe(false);
    expect(win.classList.contains('is-drawn')).toBe(true);
    await waitFor(() => expect(win.querySelector('.atlas-page-preview__stash-btn')).not.toBeNull());
    // Saved layout must remain untouched (not clobbered by the temporarily narrow 600px startup width).
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toMatchObject({ left: 820, top: 240, width: 320, height: 420 });

    harness.manager.destroy();
  });

  it('guards M/W hotkeys against Shift, overlays, plugin overlays, inactive leaves, and resolves hover over focus deterministically', async () => {
    expect(pagePreviewHotkey(new KeyboardEvent('keydown', { key: 'M', code: 'KeyM', shiftKey: true }))).toBeNull();
    expect(pagePreviewHotkey(new KeyboardEvent('keydown', { key: 'W', code: 'KeyW', shiftKey: true }))).toBeNull();
    expect(pagePreviewHotkey(new KeyboardEvent('keydown', { key: 'ь', code: 'KeyM' }))).toBe('stash');
    expect(pagePreviewHotkey(new KeyboardEvent('keydown', { key: 'ц', code: 'KeyW' }))).toBe('close');
    expect(pagePreviewHotkey(new KeyboardEvent('keydown', { key: 'z', code: 'KeyW' }))).toBeNull();

    const harness = createHarness();
    const pin2Id = harness.store.getState().addNotePin(200, 220, '', 'book', { link: { kind: 'book-page', book: 'sha-guide', page: 20 } });
    const stashPage = vi.fn(() => vi.fn());
    bookProvider.set(makeProvider({ stashPage }));

    harness.store.getState().savePinnedNotePreview({ anchorId: harness.pin.id, kind: 'book-page', left: 20, top: 20, width: 240, height: 320 });
    harness.store.getState().savePinnedNotePreview({ anchorId: pin2Id, kind: 'book-page', left: 300, top: 20, width: 240, height: 320 });
    await act(async () => { harness.eventBus.emit('map-loaded'); });

    const [winA, winB] = [...document.querySelectorAll<HTMLElement>('.atlas-page-preview-window')];
    expect(winA && winB).toBeTruthy();
    winA!.style.zIndex = '6';
    winB!.style.zIndex = '8';
    winA!.focus();

    // Blocking overlays prevent M/W even when focused.
    const dmScreen = document.body.createDiv({ cls: 'atlas-dm-screen-wrapper' });
    expect(ownsPagePreviewHotkey(winA!)).toBe(false);
    dmScreen.remove();

    const inertView = harness.leafRoot.firstElementChild as HTMLElement;
    inertView.setAttribute('inert', '');
    expect(ownsPagePreviewHotkey(winA!)).toBe(false);
    inertView.removeAttribute('inert');

    // Focus or event target inside a plugin overlay prevents M/W.
    const pluginOverlay = harness.leafRoot.createDiv({ cls: 'atlas-plugin-overlay' });
    const readerBtn = pluginOverlay.createEl('button');
    readerBtn.focus();
    expect(ownsPagePreviewHotkey(winA!, new KeyboardEvent('keydown', { key: 'm' }))).toBe(false);
    winA!.focus();
    const overlayEvent = new KeyboardEvent('keydown', { key: 'm', bubbles: true });
    Object.defineProperty(overlayEvent, 'target', { value: readerBtn });
    expect(ownsPagePreviewHotkey(winA!, overlayEvent)).toBe(false);
    pluginOverlay.remove();

    // Inactive workspace leaf prevents M/W even when focused.
    harness.leafRoot.classList.remove('mod-active');
    expect(ownsPagePreviewHotkey(winA!)).toBe(false);
    harness.leafRoot.classList.add('mod-active');

    // Hover beats focus deterministically across multiple pinned previews.
    const hoverB = vi.spyOn(winB!, 'matches').mockImplementation((sel) => sel === ':hover');
    expect(ownsPagePreviewHotkey(winA!)).toBe(false);
    expect(ownsPagePreviewHotkey(winB!)).toBe(true);

    // When two previews match :hover, the top-most z-index wins.
    const hoverA = vi.spyOn(winA!, 'matches').mockImplementation((sel) => sel === ':hover');
    expect(ownsPagePreviewHotkey(winA!)).toBe(false);
    expect(ownsPagePreviewHotkey(winB!)).toBe(true);
    hoverA.mockRestore();
    hoverB.mockRestore();

    harness.manager.destroy();
  });

  it('keeps stashed previews hidden and persists stashed: true before bookProvider registers', async () => {
    const harness = createHarness();
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id, kind: 'book-page', left: 100, top: 100, width: 300, height: 400, stashed: true,
    });

    await act(async () => { harness.eventBus.emit('map-loaded'); });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(win.classList.contains('is-stashed')).toBe(true);

    // Saving / unloading before provider registers keeps stashed: true.
    harness.manager.savePinnedPreviewStates();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toMatchObject({ stashed: true });

    // Once a provider with stashPage registers, it stashes cleanly without ever flashing visible.
    const stashPage = vi.fn(() => vi.fn());
    await act(async () => { bookProvider.set(makeProvider({ stashPage })); });
    expect(stashPage).toHaveBeenCalledTimes(1);
    expect(win.classList.contains('is-stashed')).toBe(true);

    harness.manager.destroy();
  });

  it('keeps a pinned preview visible and unstashed when provider.stashPage throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const harness = createHarness();
    const api = createAtlasApi(harness.app, () => harness.app, '1.0.0');
    api.books.setProvider(makeProvider({ stashPage: () => { throw new Error('boom'); } }));

    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id, kind: 'book-page', left: 100, top: 100, width: 300, height: 400,
    });
    await act(async () => { harness.eventBus.emit('map-loaded'); });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    win.focus();

    await act(async () => {
      win.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true, cancelable: true }));
    });
    expect(win.classList.contains('is-stashed')).toBe(false);
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).not.toHaveProperty('stashed');

    harness.manager.destroy();
  });

  it('forgets pinnedNotePreviews entry when a pin is edited to a different book page', async () => {
    const harness = createHarness();
    bookProvider.set(makeProvider());
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id, kind: 'book-page', left: 100, top: 100, width: 300, height: 400,
    });
    await act(async () => { harness.eventBus.emit('map-loaded'); });
    await waitFor(() => expect(document.querySelector('.atlas-page-preview-window')).not.toBeNull());

    harness.store.getState().patchObject('pins', harness.pin.id, {
      link: { kind: 'book-page', book: 'sha-guide', page: 45 },
    });
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
    expect(harness.store.getState().pinnedNotePreviews[harness.pin.id]).toBeUndefined();

    harness.manager.destroy();
  });

  it('stops an active pointer drag when stashed via M so subsequent moves do not desync position', async () => {
    const harness = createHarness();
    bookProvider.set(makeProvider({ stashPage: vi.fn(() => vi.fn()) }));
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id, kind: 'book-page', left: 100, top: 100, width: 300, height: 400,
    });
    await act(async () => { harness.eventBus.emit('map-loaded'); });
    const win = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(found).not.toBeNull();
      return found!;
    });
    setBox(win, { left: 100, top: 100, width: 300, height: 400 });
    win.focus();

    win.dispatchEvent(pointerEvent('pointerdown', { button: 0, clientX: 150, clientY: 150, bubbles: true }));
    document.dispatchEvent(pointerEvent('pointermove', { clientX: 190, clientY: 180, bubbles: true }));
    expect(win.classList.contains('is-dragging')).toBe(true);
    const leftAtStash = win.style.left;

    await act(async () => {
      win.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', bubbles: true, cancelable: true }));
    });
    expect(win.classList.contains('is-stashed')).toBe(true);
    expect(win.classList.contains('is-dragging')).toBe(false);

    document.dispatchEvent(pointerEvent('pointermove', { clientX: 400, clientY: 400, bubbles: true }));
    expect(win.style.left).toBe(leftAtStash);

    harness.manager.destroy();
  });

  it('ignores empty-path hidePreview calls for book-page previews and forwards force to close pinned previews', async () => {
    const harness = createHarness();
    bookProvider.set(makeProvider());
    harness.store.getState().savePinnedNotePreview({
      anchorId: harness.pin.id, kind: 'book-page', left: 100, top: 100, width: 300, height: 400,
    });
    await act(async () => { harness.eventBus.emit('map-loaded'); });
    await waitFor(() => expect(document.querySelector('.atlas-page-preview-window')).not.toBeNull());

    harness.manager.hidePreview('', true);
    expect(document.querySelector('.atlas-page-preview-window')).not.toBeNull();

    harness.manager.hidePreview(harness.pin.id, false);
    expect(document.querySelector('.atlas-page-preview-window')).not.toBeNull();

    harness.manager.hidePreview(harness.pin.id, true);
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();

    harness.manager.destroy();
  });
});
