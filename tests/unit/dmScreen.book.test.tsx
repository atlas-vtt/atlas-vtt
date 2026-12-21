// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { BookProvider } from '../../src/app/api/apiTypes';
import { bookProvider } from '../../src/app/books/bookProvider';
import { BOOKS_FILE, serializeBooks } from '../../src/app/books/booksFile';
import type { BookAsset } from '../../src/app/books/bookTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/resources/useMapResources', () => ({ useMapResources: () => [] }));
vi.mock('../../src/app/react/root/AtlasUIContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/react/root/AtlasUIContext')>(),
  useAtlasUI: () => ({ app: current.app, view: {} }),
}));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (value: typeof state) => unknown) => selector(state),
  useViewStoreHook: () => state,
}));

import DMScreen from '../../src/app/react/components/DMScreen';

const GUIDE = 'Books/Field Guide.pdf';
const BESTIARY = 'Books/Bestiary.pdf';
const book = (id: string, name: string, pdfPath: string | null, fields: Partial<BookAsset> = {}): BookAsset => ({
  id, type: 'book', name, customName: null, collection: 'Default', collectionUid: null, tags: [],
  createdAt: 1, modifiedAt: 2, coverPath: null, pdfPath, aspect: null, provider: 'reader', ...fields,
});
const LIBRARY = [book('guide', 'Field Guide', GUIDE, { customName: 'My Guide' }), book('bestiary', 'Bestiary', BESTIARY), book('elsewhere', 'Loose', null)];

const current: { app: App } = { app: null as never };
const state = {
  objects: { tokens: {} },
  dmScreenPage: 'statblocks',
  setDMScreenPage: vi.fn(),
  initiative: { entries: [], isActive: false, round: 0 },
  dmNotePath: null as string | null,
  setDMNotePath: vi.fn((path: string | null) => { state.dmNotePath = path; }),
  updateToken: vi.fn(),
};

/** A provider that shows a book as a button and a text field in the host, and counts what it was asked. */
function reader(fields: Partial<BookProvider> = {}): BookProvider & { shown: string[]; removed: string[] } {
  const shown: string[] = [];
  const removed: string[] = [];
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null, subscribe: () => () => undefined,
    forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
    show: (bookId, host) => {
      shown.push(bookId);
      const page = host.ownerDocument.createElement('button');
      page.className = 'page';
      page.textContent = `Page of ${bookId}`;
      const find = host.ownerDocument.createElement('input');
      find.className = 'find';
      find.type = 'text';
      host.append(page, find);
      return () => { removed.push(bookId); host.replaceChildren(); };
    },
    shown, removed, ...fields,
  };
}

/** What a listener behind the screen hears, as the map's hotkeys would. */
function keysBehind(): string[] {
  const heard: string[] = [];
  const hear = (event: KeyboardEvent): void => { heard.push(event.key); };
  window.addEventListener('keydown', hear);
  stopHearing = () => window.removeEventListener('keydown', hear);
  return heard;
}
let stopHearing = (): void => undefined;

beforeEach(() => {
  current.app = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks(LIBRARY), [GUIDE]: 'PDF', [BESTIARY]: 'PDF', 'Session.md': '# Session' } }).app;
});
afterEach(() => {
  stopHearing();
  cleanup();
  bookProvider.clear();
  state.dmNotePath = null;
  state.setDMNotePath.mockClear();
  state.setDMScreenPage.mockClear();
});

const kinds = (): string[] => [...document.querySelectorAll('.atlas-dm-link-kind [role="radio"], .atlas-dm-link-kind button')].map((option) => option.textContent ?? '');

describe('linking a book on the DM screen', () => {
  it('offers books beside notes only while a provider that shows books is registered and the library holds some', async () => {
    render(<DMScreen isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(document.querySelector('.atlas-linked-note-search')).not.toBeNull());
    expect(kinds()).toEqual([]);
    act(() => { bookProvider.set(reader({ show: undefined })); });
    await act(async () => undefined);
    expect(kinds()).toEqual([]);
    act(() => { bookProvider.set(reader()); });
    await waitFor(() => expect(kinds()).toEqual(['Notes', 'Books']));
  });

  it('offers none with a provider that shows books while the library holds none in the vault', async () => {
    current.app = createInMemoryApp({ files: { [BOOKS_FILE]: serializeBooks([LIBRARY[2]!]) } }).app;
    bookProvider.set(reader());
    render(<DMScreen isOpen onClose={vi.fn()} />);
    await act(async () => undefined);
    expect(kinds()).toEqual([]);
  });

  it('lists the library\'s books by the names it shows, and stores the chosen book\'s PDF path', async () => {
    bookProvider.set(reader());
    render(<DMScreen isOpen onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('Books'));
    const names = [...document.querySelectorAll('.atlas-linked-note-item-name')].map((name) => name.textContent);
    expect(names.sort()).toEqual(['Bestiary', 'My Guide']);
    fireEvent.click(screen.getByText('My Guide'));
    expect(state.setDMNotePath).toHaveBeenCalledWith(GUIDE);
  });
});

describe('a book linked on the DM screen', () => {
  it('is shown by its provider in a host of the pane, once, and taken away as the pane leaves, the book changes, the provider goes or the screen closes', async () => {
    const provider = reader();
    bookProvider.set(provider);
    state.dmNotePath = GUIDE;
    const view = render(<DMScreen isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(provider.shown).toEqual(['guide']));
    expect(document.querySelector('.atlas-dm-notes-content > .atlas-dm-book-host .page')?.textContent).toBe('Page of guide');
    expect(screen.getByRole('heading').textContent).toBe('My Guide');

    // The book changes.
    state.dmNotePath = BESTIARY;
    view.rerender(<DMScreen isOpen onClose={vi.fn()} />);
    expect(provider.removed).toEqual(['guide']);
    expect(provider.shown).toEqual(['guide', 'bestiary']);
    // The pane leaves: another note is linked.
    state.dmNotePath = 'Session.md';
    view.rerender(<DMScreen isOpen onClose={vi.fn()} />);
    expect(provider.removed).toEqual(['guide', 'bestiary']);
    // The provider goes.
    state.dmNotePath = GUIDE;
    view.rerender(<DMScreen isOpen onClose={vi.fn()} />);
    expect(provider.shown).toEqual(['guide', 'bestiary', 'guide']);
    act(() => bookProvider.clear());
    expect(provider.removed).toEqual(['guide', 'bestiary', 'guide']);
    // The screen closes.
    act(() => { bookProvider.set(provider); });
    expect(provider.shown).toEqual(['guide', 'bestiary', 'guide', 'guide']);
    view.rerender(<DMScreen isOpen={false} onClose={vi.fn()} />);
    expect(provider.removed).toEqual(['guide', 'bestiary', 'guide', 'guide']);
  });

  it('fills the host once a provider registers while the screen is open', async () => {
    state.dmNotePath = GUIDE;
    render(<DMScreen isOpen onClose={vi.fn()} />);
    await act(async () => undefined);
    const provider = reader();
    act(() => { bookProvider.set(provider); });
    await waitFor(() => expect(provider.shown).toEqual(['guide']));
    expect(document.querySelector('.atlas-dm-book-host .page')).not.toBeNull();
  });

  it('without a provider says so in one line under the file\'s name, and keeps the link', async () => {
    state.dmNotePath = GUIDE;
    render(<DMScreen isOpen onClose={vi.fn()} />);
    await act(async () => undefined);
    expect(screen.getByRole('heading').textContent).toBe('Field Guide');
    expect(document.querySelector('.atlas-dm-book-missing')?.textContent).toBe('Turn on your book reader to read this book here.');
    expect(document.querySelector('.atlas-dm-book-host')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open book' })).toBeNull();
    expect(state.setDMNotePath).not.toHaveBeenCalled();
  });

  it('says so too where no book of the library has that PDF', async () => {
    bookProvider.set(reader());
    state.dmNotePath = 'Books/Unknown.pdf';
    render(<DMScreen isOpen onClose={vi.fn()} />);
    await act(async () => undefined);
    expect(document.querySelector('.atlas-dm-book-missing')?.textContent).toBe('This PDF is not among your books.');
  });

  it('opens the book in its own panel once the screen has closed, and links another in its place', async () => {
    const provider = reader();
    bookProvider.set(provider);
    state.dmNotePath = GUIDE;
    const onClose = vi.fn(() => expect(provider.open).not.toHaveBeenCalled());
    render(<DMScreen isOpen onClose={onClose} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open book' }));
    expect(provider.open).not.toHaveBeenCalled();
    await waitFor(() => expect(provider.open).toHaveBeenCalledWith('guide'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Link a different note' }));
    expect(state.setDMNotePath).toHaveBeenCalledWith(null);
  });
});

describe('the keys of a book on the DM screen', () => {
  async function openBook(onClose = vi.fn()) {
    bookProvider.set(reader());
    state.dmNotePath = GUIDE;
    // The screen stands in the active map's leaf, where its keys are its own.
    const leaf = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
    const { container } = render(<DMScreen isOpen onClose={onClose} />, { container: leaf });
    await waitFor(() => expect(container.querySelector('.atlas-dm-book-host .page')).not.toBeNull());
    return {
      page: container.querySelector<HTMLElement>('.atlas-dm-book-host .page')!,
      find: container.querySelector<HTMLInputElement>('.atlas-dm-book-host .find')!,
      screenEl: container.querySelector<HTMLElement>('.atlas-dm-screen-wrapper')!,
    };
  }

  it('change pages with the arrows until the book holds the keys, which a press in it takes', async () => {
    const { page, screenEl } = await openBook();
    fireEvent.keyDown(screenEl, { key: 'ArrowRight' });
    expect(state.setDMScreenPage).toHaveBeenCalledTimes(1);
    fireEvent.click(page);
    fireEvent.keyDown(page, { key: 'ArrowRight' });
    fireEvent.keyDown(screenEl, { key: 'ArrowRight' });
    expect(state.setDMScreenPage).toHaveBeenCalledTimes(1);
  });

  it('keep what is typed in the book from everything behind the screen, and Escape hands the keys back', async () => {
    const { page, screenEl } = await openBook();
    fireEvent.click(page);
    const heard = keysBehind();
    fireEvent.keyDown(page, { key: 'g' });
    expect(heard).toEqual([]);
    fireEvent.keyDown(page, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(screenEl));
    // The screen hears its keys again from its next render on.
    await act(async () => undefined);
    fireEvent.keyDown(screenEl, { key: 'ArrowRight' });
    expect(state.setDMScreenPage).toHaveBeenCalledTimes(1);
  });

  it('close the screen with Tab from the book, but not from a text field of it', async () => {
    const onClose = vi.fn();
    const { page, find } = await openBook(onClose);
    fireEvent.click(find);
    const heard = keysBehind();
    fireEvent.keyDown(find, { key: 'Tab' });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(onClose).not.toHaveBeenCalled();
    expect(heard).toEqual([]);
    fireEvent.click(page);
    fireEvent.keyDown(page, { key: 'Tab' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
