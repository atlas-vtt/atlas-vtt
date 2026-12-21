// @vitest-environment jsdom
import type { App } from 'obsidian';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { takeBook } from '../../../src/app/books/libraryBooks';
import { deleteBookCards } from '../../../src/app/packages/components/asset-manager/utils/bookActions';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import type { AnyAsset } from '../../../src/app/packages/components/asset-manager/types';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const IMPORTED = 'atlas-vtt/collections/Monsters/books/Field Guide.pdf';
const OWN = 'Library/Atlas of Lost Roads.pdf';
const STATBLOCK = 'atlas-vtt/collections/Monsters/statblocks/Aboleth.md';
const TOKEN = 'atlas-vtt/collections/Monsters/tokens/aboleth.webp';

function reader(): BookProvider & Record<'forget', ReturnType<typeof vi.fn>> {
  return {
    id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
    subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
  } as never;
}

/** A library of three books: one whose PDF Atlas's provider copied into the collection, one of the user's own PDF, and one with no PDF in the vault. */
async function library() {
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files: { [IMPORTED]: 'PDF', [OWN]: 'PDF', [STATBLOCK]: 'statblock', [TOKEN]: 'token' } });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const provider = reader();
  bookProvider.set(provider);
  const take = (id: string, name: string, pdfPath: string | null) => takeBook(vault.app, provider, { id, name, collectionId: 'Monsters', coverPath: null, pdfPath, workedAt: null }, () => true);
  await take('a1', 'Field Guide', IMPORTED);
  await take('b2', 'Atlas of Lost Roads', OWN);
  await take('c3', 'Lost Pages', null);
  const card = (id: string): AnyAsset => bookCard(vault.app, BookStore.forApp(vault.app).get(id)!, null);
  return { ...vault, provider, card };
}

const option = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('.atlas-text-dialog input[type="checkbox"]');

async function press(label: string): Promise<void> {
  const button = await waitFor(() => screen.getByRole('button', { name: label }));
  act(() => button.click());
}

/** Starts deleting the books, waits for its dialog, and gives back the dialog's texts, the checkbox and the deletion. */
async function ask(app: App, books: AnyAsset[]) {
  const deleting = deleteBookCards(app, books, vi.fn());
  const dialog = await waitFor(() => {
    const found = document.querySelector('.atlas-text-dialog');
    if (!found) throw new Error('No dialog.');
    return found;
  });
  return { deleting, title: dialog.querySelector('.atlas-text-dialog__title')?.textContent, text: dialog.textContent ?? '', box: option() };
}

beforeEach(() => bookProvider.clear());
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('deleting a book', () => {
  it('asks to delete the book by its name, says what goes and what stays, and offers to trash the PDF Atlas copied in, ticked', async () => {
    const { app, card } = await library();
    const { deleting, title, text, box } = await ask(app, [card('a1')]);
    expect(title).toBe('Delete “Field Guide”?');
    expect(text).toContain('Your highlights, notes and bookmarks in it go with it. Statblocks and tokens made from it stay.');
    expect(box?.checked).toBe(true);
    expect(box?.parentElement?.textContent).toBe('Also move the PDF to the trash');
    await press('Cancel');
    await deleting;
  });

  it('leaves the user\'s own PDF elsewhere in the vault unticked, and offers none for a book with no PDF in the vault', async () => {
    const { app, card } = await library();
    const own = await ask(app, [card('b2')]);
    expect(own.box?.checked).toBe(false);
    await press('Cancel');
    await own.deleting;
    const none = await ask(app, [card('c3')]);
    expect(none.box).toBeNull();
    await press('Cancel');
    await none.deleting;
  });

  it('asks for several by their count, ticked only while every PDF lies in its collection, and says how many lie elsewhere', async () => {
    const { app, card } = await library();
    const imported = await ask(app, [card('a1'), card('c3')]);
    expect(imported.title).toBe('Delete 2 books?');
    expect(imported.text).toContain('Your highlights, notes and bookmarks in them go with them. Statblocks and tokens made from them stay.');
    expect([imported.box?.checked, imported.box?.parentElement?.textContent]).toEqual([true, 'Also move their PDFs to the trash']);
    await press('Cancel');
    await imported.deleting;
    const mixed = await ask(app, [card('a1'), card('b2')]);
    expect([mixed.box?.checked, mixed.box?.parentElement?.textContent]).toEqual([false, 'Also move their PDFs to the trash, with the one kept elsewhere in your vault']);
    await press('Cancel');
    await mixed.deleting;
  });

  it('does nothing when cancelled', async () => {
    const { app, files, provider, card } = await library();
    const { deleting } = await ask(app, [card('a1')]);
    await press('Cancel');
    await deleting;
    expect([provider.forget.mock.calls, BookStore.forApp(app).get('a1')?.id, files.has(IMPORTED)]).toEqual([[], 'a1', true]);
  });

  it('takes the book out of the library, has its provider delete what it kept, and trashes the PDF through Obsidian\'s trash, the statblocks and tokens staying', async () => {
    const { app, files, provider, card } = await library();
    const { deleting } = await ask(app, [card('a1')]);
    await press('Delete');
    await deleting;
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(BookStore.forApp(app).get('a1')).toBeUndefined();
    expect(vi.mocked(app.fileManager.trashFile).mock.calls.map(([file]) => file.path)).toEqual([IMPORTED]);
    expect([files.has(IMPORTED), files.get(STATBLOCK), files.get(TOKEN), files.has(OWN)]).toEqual([false, 'statblock', 'token', true]);
  });

  it('keeps the PDF when the box is unticked', async () => {
    const { app, files, provider, card } = await library();
    const { deleting, box } = await ask(app, [card('a1')]);
    act(() => box?.click());
    await press('Delete');
    await deleting;
    expect(provider.forget).toHaveBeenCalledWith('a1');
    expect(app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(files.get(IMPORTED)).toBe('PDF');
  });

  it('trashes the user\'s own PDF only when they tick it, and is not held up by a provider that never answers', async () => {
    const { app, files, provider, card } = await library();
    provider.forget.mockImplementation(() => new Promise(() => undefined));
    const { deleting, box } = await ask(app, [card('a1'), card('b2'), card('c3')]);
    act(() => box?.click());
    await press('Delete');
    await deleting;
    expect(provider.forget.mock.calls).toEqual([['a1'], ['b2'], ['c3']]);
    expect(BookStore.forApp(app).getSnapshot()).toEqual([]);
    expect([files.has(IMPORTED), files.has(OWN)]).toEqual([false, false]);
  });
});
