import '../setup/obsidianDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { WorkspaceLeaf } from 'obsidian';
import css from '../../styles/main.scss?inline';
import { bookProvider } from '../../src/app/books/bookProvider';
import type { BookProvider, PageShown } from '../../src/app/api/apiBookTypes';
import { NotePreviewUIManager } from '../../src/app/services/NotePreviewUIManager';
import { createUILayers } from '../../src/app/services/uiLayers';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { BookPageLink } from '../../src/app/types/pinLinkTypes';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { centreOf, mouse, pressAndMove } from './realMouse';

const VIEW_ID = 'gpu-book-page-preview';
const LINK: BookPageLink = { kind: 'book-page', book: 'sha-rulebook', page: 14 };

const THEME = `
  body {
    margin: 0;
    --background-primary: #1e1e1e;
    --background-secondary: #262626;
    --background-modifier-hover: rgba(255, 255, 255, 0.08);
    --background-modifier-border: rgba(255, 255, 255, 0.14);
    --text-normal: #e6e6e6;
    --text-muted: #9e9e9e;
    --interactive-accent: rgb(124, 58, 237);
    --mono-100: #ffffff;
    --mono-rgb-100: 255, 255, 255;
    --font-ui-small: 13px;
    --font-ui-smaller: 12px;
    --shadow-s: 0 2px 8px rgba(0, 0, 0, 0.25);
    --shadow-l: 0 10px 30px rgba(0, 0, 0, 0.4);
  }
  .workspace-leaf {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    contain: strict;
  }
`;

function makeProvider(overrides: Partial<BookProvider> = {}): BookProvider {
  return {
    id: 'atlas-books-gpu',
    open: vi.fn(),
    openAt: vi.fn(),
    showPage: vi.fn((_book, _subpath, host, shown: PageShown) => {
      shown.sized(0.75);
      const canvas = host.ownerDocument.createElement('canvas');
      canvas.width = 300;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#f5f0e4';
        ctx.fillRect(0, 0, 300, 400);
      }
      host.replaceChildren(canvas);
      shown.drawn();
      return () => host.replaceChildren();
    }),
    add: vi.fn(),
    drop: vi.fn(),
    status: vi.fn(() => null),
    subscribe: vi.fn(() => () => undefined),
    forget: vi.fn(async () => undefined),
    collectionChanged: vi.fn(),
    ...overrides,
  };
}

describe('Book page preview window in a real browser', () => {
  let style: HTMLStyleElement | null = null;
  let manager: NotePreviewUIManager | null = null;

  beforeEach(async () => {
    await page.viewport(1000, 700);
    style = document.createElement('style');
    style.textContent = THEME + css;
    document.head.appendChild(style);
  });

  afterEach(() => {
    manager?.destroy();
    manager = null;
    bookProvider.clear();
    style?.remove();
    style = null;
    document.body.empty();
  });

  function setup(): { eventBus: EventEmitter; atlasLeaf: WorkspaceLeaf; pin: ReturnType<ReturnType<typeof createViewAtlasStore>['getState']>['objects']['pins'][string] } {
    const { app } = createInMemoryApp();
    const leafRoot = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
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
    const eventBus = new EventEmitter();
    manager = new NotePreviewUIManager(app, eventBus, store, VIEW_ID);
    manager.setViewElement(viewContainer);
    return { eventBus, atlasLeaf, pin: store.getState().objects.pins[pinId]! };
  }

  it('opens on Mod hover, wheel-zooms within bounds, drags from the middle when pinned, opens in book, and unpins away', async () => {
    const openAt = vi.fn();
    bookProvider.set(makeProvider({ openAt }));
    const { eventBus, atlasLeaf, pin } = setup();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    eventBus.emit('pin-hover-preview', { pin, screenX: 140, screenY: 120, sourceLeaf: atlasLeaf });

    const win = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(win.classList.contains('is-drawn')).toBe(true);
    expect(win.querySelector('canvas')).not.toBeNull();
    expect(win.querySelector('.atlas-note-preview-close-btn')).toBeNull();

    const beforeZoom = win.getBoundingClientRect();
    expect(beforeZoom.width / beforeZoom.height).toBeCloseTo(0.75, 1);

    // Wheel up zooms larger, clamped within the 1000×700 map view.
    const mid = centreOf(win);
    await mouse.wheel(mid.x, mid.y, -150);
    await vi.waitFor(() => expect(win.getBoundingClientRect().width).toBeGreaterThan(beforeZoom.width));
    const grown = win.getBoundingClientRect();
    expect(grown.width / grown.height).toBeCloseTo(0.75, 1);
    expect(grown.right).toBeLessThanOrEqual(1000);
    expect(grown.bottom).toBeLessThanOrEqual(700);

    // Wheel down shrinks back down.
    const midGrown = centreOf(win);
    await mouse.wheel(midGrown.x, midGrown.y, 150);
    await vi.waitFor(() => expect(win.getBoundingClientRect().width).toBeLessThan(grown.width));

    // Hover over the page reveals top-right controls; click Pin, then release Mod.
    const pinBtn = await vi.waitFor(() => {
      const btn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__pin-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    const openBtn = win.querySelector<HTMLButtonElement>('.atlas-page-preview__open-btn')!;
    await mouse.hover(mid.x, mid.y);
    await vi.waitFor(() => expect(parseFloat(getComputedStyle(win.querySelector('.atlas-page-preview__controls')!).opacity)).toBeGreaterThan(0.5));

    expect(pinBtn.getAttribute('aria-label')).toBe('Pin page');
    pinBtn.click();
    expect(win.classList.contains('is-pinned')).toBe(true);
    await vi.waitFor(() => expect(pinBtn.getAttribute('aria-label')).toBe('Unpin page'));
    // Neutral pinned state: no accent color.
    expect(getComputedStyle(pinBtn).color).not.toBe('rgb(124, 58, 237)');
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', ctrlKey: false }));
    expect(document.querySelector('.atlas-page-preview-window')).toBe(win);

    // Drag from the middle of the page moves the window.
    const beforeDrag = win.getBoundingClientRect();
    const dragFrom = centreOf(win);
    const dragTo = { x: dragFrom.x + 120, y: dragFrom.y + 60 };
    await pressAndMove(dragFrom, dragTo, 8);
    await mouse.up(dragTo.x, dragTo.y);
    await vi.waitFor(() => expect(win.getBoundingClientRect().left).toBeGreaterThan(beforeDrag.left + 80));

    // Open in book hands the page over to the reader and closes the pinned preview.
    openBtn.click();
    expect(openAt).toHaveBeenCalledWith('sha-rulebook', 'page=14');
    expect(document.querySelector('.atlas-page-preview-window')).toBeNull();
  });

  it('shows unavailable copy and hides Open in book when no provider is registered', async () => {
    const { eventBus, atlasLeaf, pin } = setup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    eventBus.emit('pin-hover-preview', { pin, screenX: 140, screenY: 120, sourceLeaf: atlasLeaf });

    const win = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>('.atlas-page-preview-window');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(win.classList.contains('is-unavailable')).toBe(true);
    expect(getComputedStyle(win.querySelector('.atlas-page-preview__unavailable')!).display).toBe('flex');
    await vi.waitFor(() => expect(win.querySelector('.atlas-page-preview__pin-btn')).not.toBeNull());
    expect(win.querySelector('.atlas-page-preview__open-btn')).toBeNull();
  });
});
