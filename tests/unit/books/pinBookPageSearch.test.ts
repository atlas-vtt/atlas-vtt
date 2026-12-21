// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookPageLinkInText } from '../../../src/app/books/bookPageLinks';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { createPinNoteSearch } from '../../../src/app/tools/pinNoteSearch';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { NotePinTool } from '../../../src/app/tools/NotePinTool';
import { EventEmitter } from '../../../src/app/utils/typedEmitter';
import type { BookBookmark, BookProvider } from '../../../src/app/api/apiBookTypes';
import type { BookPageLink } from '../../../src/app/types/pinLinkTypes';
import { BookStore } from '../../../src/app/books/BookStore';
import { BOOKS_FILE, serializeBooks } from '../../../src/app/books/booksFile';

const GUIDE: BookAsset = {
  id: 'book-guide',
  name: 'Dungeon Guide',
  customName: null,
  collection: 'default',
  tags: [],
  coverPath: null,
  pdfPath: 'Books/Dungeon Guide.pdf',
  provider: 'atlas-statblock-importer',
  workedAt: 1,
  aspect: 0.77,
};

const ATLAS_BOOK: BookAsset = {
  ...GUIDE,
  id: 'book-bestiary',
  name: 'Bestiary',
  pdfPath: 'Books/Bestiary.pdf',
};

describe('book page links in text', () => {
  it('reads wikilinks, markdown links with encoded spaces, and rect boxes into a BookPageLink', () => {
    const { app } = createInMemoryApp({ files: { 'Books/Dungeon Guide.pdf': '' } });
    expect(bookPageLinkInText(app, [GUIDE], '[[Books/Dungeon Guide.pdf#page=12|Dungeon Guide, p. 12]]', 'Maps/Keep.atlasmap')).toEqual({
      kind: 'book-page',
      book: 'book-guide',
      page: 12,
    });
    expect(
      bookPageLinkInText(app, [GUIDE], '[Dungeon Guide, p. 3](Books/Dungeon%20Guide.pdf#page=3&offset=,540,&rect=72,500,300,540&color=yellow)', 'Maps/Keep.atlasmap'),
    ).toEqual({
      kind: 'book-page',
      book: 'book-guide',
      page: 3,
      rect: [72, 500, 300, 540],
    });
    expect(bookPageLinkInText(app, [GUIDE], '[[Notes/Tavern.md#Hall]]', '')).toBeNull();
    expect(bookPageLinkInText(app, [GUIDE], '[[Books/Other.pdf#page=2]]', '')).toBeNull();
    expect(bookPageLinkInText(app, [GUIDE], '[[Books/Dungeon Guide.pdf#heading]]', '')).toBeNull();
  });
});

describe('choosing, pasting and dropping a book page in the pin picker', () => {
  let container: HTMLElement;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    container?.remove();
  });

  function setup(books: readonly BookAsset[] = [GUIDE, ATLAS_BOOK], bookmarks: readonly BookBookmark[] = []): {
    onPick: ReturnType<typeof vi.fn>;
    onPickBook: ReturnType<typeof vi.fn>;
    input: HTMLInputElement;
  } {
    const { app } = createInMemoryApp({ files: { 'Tavern.md': '# Hall', 'Books/Dungeon Guide.pdf': '', 'Books/Bestiary.pdf': '' } });
    app.vault.getAllLoadedFiles = () => app.vault.getFiles();
    const onPick = vi.fn();
    const onPickBook = vi.fn();
    container = document.body.createDiv();
    createPinNoteSearch(container, {
      app,
      mapPath: 'Maps/Keep.atlasmap',
      onPick,
      onCancel: vi.fn(),
      books: () => books,
      bookmarks: () => bookmarks,
      onPickBook,
    });
    const input = container.querySelector<HTMLInputElement>('.pin-search-input')!;
    return { onPick, onPickBook, input };
  }

  const type = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  const press = (input: HTMLInputElement, key: string): void => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };

  it('picks a book, prompts for a page number, and links the typed page', () => {
    const { onPickBook, input } = setup();
    type(input, 'Bestiary');
    expect(container.querySelector('.pin-result-item.is-active .pin-result-name')?.textContent).toBe('Bestiary');
    expect(container.querySelector('.pin-result-item.is-active .pin-result-badge.is-book')?.textContent).toBe('Book');

    press(input, 'Enter');
    expect(input.value).toBe('Bestiary#');
    expect(container.querySelector('.pin-empty-state')?.textContent).toBe('Type a page number');

    type(input, 'Bestiary#42');
    expect(container.querySelector('.pin-result-item.is-active .pin-result-name')?.textContent).toBe('Page 42');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-bestiary', page: 42 });
  });

  it('accepts a pasted or dropped reader link directly', () => {
    const { onPickBook, input } = setup();
    const pasted = '[[Books/Dungeon Guide.pdf#page=7&rect=10,20,30,40|Dungeon Guide, p. 7]]';
    type(input, pasted);
    expect(container.querySelector('.pin-result-item.is-active .pin-result-name')?.textContent).toBe('Page 7');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 7, rect: [10, 20, 30, 40] });

    onPickBook.mockClear();
    const dropEvent = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: {
        types: ['text/plain'],
        getData: (typeName: string) => (typeName === 'text/plain' ? '[Bestiary, p. 19](Books/Bestiary.pdf#page=19)' : ''),
      },
    });
    container.dispatchEvent(dropEvent);
    expect(container.querySelector('.pin-result-item.is-active .pin-result-name')?.textContent).toBe('Page 19');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-bestiary', page: 19 });
  });

  it('finds named bookmarks in top-level search by name or book+name, omits unnamed ones, and passes bookmark name on pick', () => {
    const bookmarks: BookBookmark[] = [
      { bookId: 'book-guide', page: 23, name: 'Sunken Shrine' },
      { bookId: 'book-guide', page: 9, name: '' },
      { bookId: 'book-bestiary', page: 44, name: 'Owlbear Lair' },
    ];
    const { onPickBook, input } = setup([GUIDE, ATLAS_BOOK], bookmarks);

    // Unnamed bookmark does not appear in top-level search
    const initialNames = [...container.querySelectorAll('.pin-result-name')].map((el) => el.textContent);
    expect(initialNames).toContain('Sunken Shrine');
    expect(initialNames).toContain('Owlbear Lair');
    expect(initialNames).not.toContain('Page 9');

    // Match by bookmark name
    type(input, 'Sunken Shrine');
    const active = container.querySelector('.pin-result-item.is-active')!;
    expect(active.querySelector('.pin-result-name')?.textContent).toBe('Sunken Shrine');
    expect(active.querySelector('.pin-header-file')?.textContent).toBe('Dungeon Guide · Page 23');
    expect(active.querySelector('.pin-result-badge.is-bookmark')?.textContent).toBe('Bookmark');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 23 }, 'Sunken Shrine');

    // Match by book name + bookmark name
    onPickBook.mockClear();
    type(input, 'Dungeon Shrine');
    expect(container.querySelector('.pin-result-item.is-active .pin-result-name')?.textContent).toBe('Sunken Shrine');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 23 }, 'Sunken Shrine');
  });

  it('lists both named and unnamed bookmarks inside a picked book, keeps exact typed page first, and hides page hint when bookmarks match', () => {
    const bookmarks: BookBookmark[] = [
      { bookId: 'book-guide', page: 9, name: '' },
      { bookId: 'book-guide', page: 23, name: 'Sunken Shrine' },
      { bookId: 'book-bestiary', page: 44, name: 'Owlbear Lair' },
    ];
    const { onPickBook, input } = setup([GUIDE, ATLAS_BOOK], bookmarks);

    type(input, 'Dungeon Guide#');
    expect(container.querySelector('.pin-empty-state')).toBeNull();
    expect([...container.querySelectorAll('.pin-result-name')].map((el) => el.textContent)).toEqual(['Page 9', 'Sunken Shrine']);

    // Pick unnamed bookmark (no name argument)
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 9 });

    // Typing a whole page number shows the exact page first, then matching bookmarks
    onPickBook.mockClear();
    type(input, 'Dungeon Guide#23');
    expect([...container.querySelectorAll('.pin-result-name')].map((el) => el.textContent)).toEqual(['Page 23', 'Sunken Shrine']);
    press(input, 'ArrowDown');
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 23 }, 'Sunken Shrine');

    // Typing a bookmark name inside BookName# filters to that bookmark
    onPickBook.mockClear();
    type(input, 'Dungeon Guide#shrine');
    expect([...container.querySelectorAll('.pin-result-name')].map((el) => el.textContent)).toEqual(['Sunken Shrine']);
    press(input, 'Enter');
    expect(onPickBook).toHaveBeenCalledWith({ kind: 'book-page', book: 'book-guide', page: 23 }, 'Sunken Shrine');

    // Non-matching query inside BookName# falls back to page hint
    type(input, 'Dungeon Guide#nowhere');
    expect(container.querySelector('.pin-empty-state')?.textContent).toBe('Type a page number');
  });

  it('prefers note headings case-insensitively when a note and a book share the same name', () => {
    const { app } = createInMemoryApp({ files: { 'Bestiary.md': '# Dragons', 'Books/Bestiary.pdf': '' } });
    app.vault.getAllLoadedFiles = () => app.vault.getFiles();
    app.metadataCache.getFileCache = (file) => (
      file.path === 'Bestiary.md'
        ? { headings: [{ heading: 'Dragons', level: 1, position: { start: { line: 0, col: 0, offset: 0 }, end: { line: 0, col: 9, offset: 9 } } }] }
        : null
    );
    const onPick = vi.fn();
    const onPickBook = vi.fn();
    container = document.body.createDiv();
    createPinNoteSearch(container, {
      app,
      mapPath: 'Maps/Keep.atlasmap',
      onPick,
      onCancel: vi.fn(),
      books: () => [ATLAS_BOOK],
      onPickBook,
    });
    const input = container.querySelector<HTMLInputElement>('.pin-search-input')!;
    type(input, 'bestiary#');
    expect([...container.querySelectorAll('.pin-result-name')].map((el) => el.textContent)).toContain('Dragons');
    expect(onPickBook).not.toHaveBeenCalled();
  });
});

describe('book-page pin edits and opening in the reader', () => {
  afterEach(() => {
    bookProvider.clear();
  });

  it('adds and edits book-page pins undoably and opens them through BookProvider.openAt', () => {
    const { app } = createInMemoryApp();
    const store = createViewAtlasStore(app, 'book-pin-tool-test');
    const eventBus = new EventEmitter();
    const tool = new NotePinTool(eventBus, app, store);
    const link: BookPageLink = { kind: 'book-page', book: 'book-guide', page: 12, rect: [10, 20, 30, 40] };

    const pinId = store.getState().addNotePin(100, 200, '', 'book', { link });
    expect(store.getState().objects.pins[pinId]?.link).toEqual(link);

    store.temporal.getState().undo();
    expect(store.getState().objects.pins[pinId]).toBeUndefined();

    store.temporal.getState().redo();
    expect(store.getState().objects.pins[pinId]?.link).toEqual(link);

    const openAt = vi.fn();
    const provider: BookProvider = {
      id: 'test-books',
      open: vi.fn(),
      openAt,
      add: vi.fn(),
      drop: vi.fn(),
      status: vi.fn(() => null),
      subscribe: vi.fn(() => () => undefined),
      forget: vi.fn(async () => undefined),
      collectionChanged: vi.fn(),
    };
    const unregister = bookProvider.set(provider);
    tool.openLinkedNote(store.getState().objects.pins[pinId]!);
    expect(openAt).toHaveBeenCalledWith('book-guide', 'page=12&rect=10,20,30,40');

    unregister();
    tool.destroy();
  });

  it('loads bookmarks in NotePinTool, names new and unnamed edited pins from the bookmark, and keeps an existing custom pin name', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const storedBook = {
      id: 'book-guide', type: 'book' as const, name: 'Dungeon Guide', customName: null, collection: 'Default',
      collectionUid: null, tags: [], createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath: 'Books/Dungeon Guide.pdf',
      aspect: 0.77, provider: 'test-books',
    };
    const { app } = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([storedBook]) } });
    app.vault.getAllLoadedFiles = () => [];
    await BookStore.forApp(app).load();

    const store = createViewAtlasStore(app, 'book-pin-bookmark-test');
    store.getState().setPersistenceEnabled(false);
    store.getState().setMapPath('Maps/Keep.atlasmap');
    const eventBus = new EventEmitter();
    const tool = new NotePinTool(eventBus, app, store);
    const provider: BookProvider = {
      id: 'test-books',
      open: vi.fn(),
      openAt: vi.fn(),
      add: vi.fn(),
      drop: vi.fn(),
      status: vi.fn(() => null),
      subscribe: vi.fn(() => () => undefined),
      forget: vi.fn(async () => undefined),
      collectionChanged: vi.fn(),
      bookmarks: vi.fn(async () => [{ bookId: 'book-guide', page: 23, name: 'Sunken Shrine' }]),
    };
    const unregister = bookProvider.set(provider);

    // Placing a new pin via bookmark sets both link and name
    eventBus.emit('tool-changed', 'note-pin');
    eventBus.emit('canvas-click', { x: 10, y: 20, worldX: 100, worldY: 200, shiftKey: false });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = document.querySelector<HTMLInputElement>('#atlas-note-pin-dropdown .pin-search-input')!;
    input.value = 'Sunken Shrine';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    const placed = Object.values(store.getState().objects.pins)[0]!;
    expect(placed.link).toEqual({ kind: 'book-page', book: 'book-guide', page: 23 });
    expect(placed.name).toBe('Sunken Shrine');

    // Editing an unnamed pin to link a named bookmark gives it the bookmark's name
    const unnamedId = store.getState().addNotePin(10, 20, 'notes/Old.md');
    window.dispatchEvent(new CustomEvent('atlas-pin-action', { detail: { action: 'edit', pin: store.getState().objects.pins[unnamedId], store } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const editInput = document.querySelector<HTMLInputElement>('#atlas-note-pin-dropdown .pin-search-input')!;
    editInput.value = 'Sunken Shrine';
    editInput.dispatchEvent(new Event('input'));
    editInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().objects.pins[unnamedId]?.name).toBe('Sunken Shrine');
    expect(store.getState().objects.pins[unnamedId]?.link).toEqual({ kind: 'book-page', book: 'book-guide', page: 23 });

    // Editing a pin that already has a custom name preserves that custom name
    const customId = store.getState().addNotePin(30, 40, 'notes/Old.md');
    store.getState().patchObject('pins', customId, { name: 'Custom Label' });
    window.dispatchEvent(new CustomEvent('atlas-pin-action', { detail: { action: 'edit', pin: store.getState().objects.pins[customId], store } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const editCustomInput = document.querySelector<HTMLInputElement>('#atlas-note-pin-dropdown .pin-search-input')!;
    editCustomInput.value = 'Sunken Shrine';
    editCustomInput.dispatchEvent(new Event('input'));
    editCustomInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().objects.pins[customId]?.name).toBe('Custom Label');
    expect(store.getState().objects.pins[customId]?.link).toEqual({ kind: 'book-page', book: 'book-guide', page: 23 });

    unregister();
    tool.destroy();
  });
});
