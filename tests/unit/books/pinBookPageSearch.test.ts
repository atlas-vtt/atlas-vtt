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
import type { BookProvider } from '../../../src/app/api/apiBookTypes';
import type { BookPageLink } from '../../../src/app/types/pinLinkTypes';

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

  function setup(books: readonly BookAsset[] = [GUIDE, ATLAS_BOOK]): {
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
});
