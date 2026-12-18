// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookSummaries } from '../../../src/app/api/apiBooks';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { BookStore } from '../../../src/app/books/BookStore';
import { takeBook } from '../../../src/app/books/libraryBooks';
import type { ContextMenuEntry } from '../../../src/app/react/components/context-menu/AtlasContextMenu';
import { AssetCard } from '../../../src/app/packages/components/asset-manager/components/AssetCard';
import { bookMenuEntries } from '../../../src/app/packages/components/asset-manager/contextMenus/bookMenuEntries';
import type { AssetContextMenuDeps } from '../../../src/app/packages/components/asset-manager/contextMenus/assetContextMenu';
import type { AssetCardHandlers } from '../../../src/app/packages/components/asset-manager/hooks/useAssetCardHandlers';
import type { BookAsset, InputModalState } from '../../../src/app/packages/components/asset-manager/types';
import { bookCard } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import InputModal from '../../../src/app/packages/components/primitives/InputModal';
import { TooltipProvider } from '../../../src/app/packages/components/primitives/tooltip';
import { AssetService } from '../../../src/app/services/AssetService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', name: 'Monster Manual', type: 'books', thumbnailUrl: 'app://covers/a1.png', tags: [], folderId: null, modifiedAt: 0,
  status: { line: '504 statblocks · 45 tokens', progress: null }, cover: { width: 8.5, height: 11 }, shelf: 11 / 8.5, ...fields,
});

function renderCard(asset: BookAsset): HTMLElement {
  const handlers: AssetCardHandlers = {
    onSelect: vi.fn(), onContextMenu: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(),
    onSpawnCountChange: vi.fn(), onOpenStatblock: vi.fn(), onArtNeeded: vi.fn(),
  };
  render(<TooltipProvider><AssetCard asset={asset} isSelected={false} isDragging={false} spawnCount={1} {...handlers} /></TooltipProvider>);
  return screen.getByRole('option');
}

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('a book\'s card', () => {
  it('is its cover alone: no name or status line under it, the name its label and the line its description', () => {
    const card = renderCard(book());
    expect(card.querySelector('.atlas-asset-card-caption')).toBeNull();
    expect(card.querySelector('.atlas-asset-card-thumb ~ *:not([hidden])')).toBeNull();
    expect(screen.getByRole('option', { name: 'Monster Manual', description: '504 statblocks · 45 tokens' })).toBe(card);
  });

  it('has its ⋯ button beside it, over the cover, as every card has', () => {
    const card = renderCard(book());
    expect(card.nextElementSibling?.matches('.atlas-asset-card-actions')).toBe(true);
    expect(card.nextElementSibling?.querySelector('.atlas-asset-card-more')).not.toBeNull();
  });

  it('shows the name on the cover\'s place until a cover is drawn', () => {
    const card = renderCard(book({ thumbnailUrl: '' }));
    expect(card.querySelector('.atlas-asset-card-thumb .atlas-asset-book-placeholder')?.textContent).toBe('Monster Manual');
  });

  it('shows a running reading as a bar on the cover, and none once it ends', () => {
    const card = renderCard(book({ status: { line: 'Reading 45 %', progress: 0.45 } }));
    const bar = card.querySelector('.atlas-asset-card-thumb [role="progressbar"]');
    expect(bar?.getAttribute('aria-valuenow')).toBe('45');
    cleanup();
    expect(renderCard(book()).querySelector('[role="progressbar"]')).toBeNull();
  });

  it('takes its cover\'s shape, and stands as far down as its cover is shorter than the tallest', () => {
    const card = renderCard(book({ cover: { width: 6, height: 9 }, shelf: 1.75 }));
    expect(card.style.getPropertyValue('--atlas-cover-ratio')).toBe('6 / 9');
    expect(Number(card.style.getPropertyValue('--atlas-cover-drop'))).toBeCloseTo(0.25);
  });
});

describe('renaming a book', () => {
  const PDF = 'Books/Field Guide.pdf';

  function reader(): BookProvider {
    return {
      id: 'reader', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null,
      subscribe: () => () => undefined, forget: vi.fn(async () => undefined), collectionChanged: vi.fn(),
    };
  }

  beforeEach(() => bookProvider.clear());

  async function library() {
    AssetService.resetInstance();
    const vault = createInMemoryApp({ files: { [PDF]: 'PDF' } });
    await AssetService.getInstance(vault.app).initialize();
    const provider = reader();
    bookProvider.set(provider);
    const upsert = (name: string): Promise<void> => takeBook(vault.app, provider, { id: 'a1', name, collectionId: null, coverPath: null, pdfPath: PDF, workedAt: null }, () => true);
    await upsert('Field Guide');
    const store = BookStore.forApp(vault.app);
    const card = (): BookAsset => bookCard(vault.app, store.get('a1')!, null);
    /** Opens Rename… on the card's menu, as the asset manager does, and returns the dialog it asks for. */
    const askToRename = (): InputModalState => {
      const setInputModalState = vi.fn();
      const deps = { app: vault.app, setInputModalState, transferTargets: [] } as unknown as AssetContextMenuDeps;
      const entry = bookMenuEntries(card(), [card()], deps).find((each): each is Extract<ContextMenuEntry, { type: 'item' }> => each.type === 'item' && each.label === 'Rename book…');
      entry!.onClick?.();
      return setInputModalState.mock.calls[0]![0] as InputModalState;
    };
    return { ...vault, store, card, askToRename, upsert };
  }

  it('gives it the user\'s name in the library and in books.list, which the provider\'s next upsert keeps', async () => {
    const { app, store, card, askToRename, upsert } = await library();
    const dialog = askToRename();
    expect(dialog).toMatchObject({ defaultValue: 'Field Guide', placeholder: 'Field Guide', allowEmpty: true });
    dialog.onConfirm('Monster Manual');
    await vi.waitFor(() => expect(card().name).toBe('Monster Manual'));
    await upsert('Field Guide (2nd printing)');
    expect(card().name).toBe('Monster Manual');
    expect((await bookSummaries(app, () => true))[0]?.name).toBe('Monster Manual');
    await store.idle();
  });

  it('gives it the provider\'s name again when the field is cleared, which the dialog accepts', async () => {
    const { card, askToRename, upsert } = await library();
    askToRename().onConfirm('Monster Manual');
    await vi.waitFor(() => expect(card().name).toBe('Monster Manual'));
    const dialog = askToRename();
    expect(dialog.placeholder).toBe('Field Guide');

    render(<InputModal isOpen onClose={vi.fn()} title={dialog.title} placeholder={dialog.placeholder} defaultValue={dialog.defaultValue} allowEmpty={dialog.allowEmpty} onConfirm={dialog.onConfirm} />);
    const field = screen.getByPlaceholderText('Field Guide');
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await vi.waitFor(() => expect(card().name).toBe('Field Guide'));
    await upsert('Field Guide (2nd printing)');
    expect(card().name).toBe('Field Guide (2nd printing)');
  });
});

describe('a book\'s cover from the provider\'s folder', () => {
  it('keeps its address while the provider says the book is worked on, and takes a new one with a new picture', async () => {
    AssetService.resetInstance();
    const { app } = createInMemoryApp();
    await AssetService.getInstance(app).initialize();
    let loads = 0;
    vi.mocked(app.vault.adapter.getResourcePath).mockImplementation((path: string) => `app://local/${path}?${++loads}`);
    const provider = { id: 'reader', collectionChanged: vi.fn() } as unknown as BookProvider;
    bookProvider.set(provider);
    const upsert = (workedAt: number, coverPath: string) =>
      takeBook(app, provider, { id: 'a1', name: 'Field Guide', collectionId: null, coverPath, pdfPath: null, workedAt }, () => true);
    const url = (): string => bookCard(app, BookStore.forApp(app).get('a1')!, null).thumbnailUrl ?? '';

    await upsert(1_000, '.obsidian/plugins/reader/covers/a1.png');
    const first = url();
    await upsert(6_000, '.obsidian/plugins/reader/covers/a1.png');
    await upsert(11_000, '.obsidian/plugins/reader/covers/a1.png');
    expect(url()).toBe(first);

    await upsert(16_000, '.obsidian/plugins/reader/covers/a1-2.png');
    expect(url()).toBe('app://local/.obsidian/plugins/reader/covers/a1-2.png?2');
  });

  it('takes a new address when its provider registers again, so a cover the plugin drew anew shows', async () => {
    AssetService.resetInstance();
    const { app } = createInMemoryApp();
    await AssetService.getInstance(app).initialize();
    let loads = 0;
    vi.mocked(app.vault.adapter.getResourcePath).mockImplementation((path: string) => `app://local/${path}?${++loads}`);
    const reader = (): BookProvider => ({ id: 'reader', collectionChanged: vi.fn() }) as unknown as BookProvider;
    const first = reader();
    bookProvider.set(first);
    await takeBook(app, first, { id: 'a1', name: 'Field Guide', collectionId: null, coverPath: '.obsidian/plugins/reader/covers/a1.png', pdfPath: null, workedAt: 1_000 }, () => true);
    const url = (): string => bookCard(app, BookStore.forApp(app).get('a1')!, null).thumbnailUrl ?? '';
    const before = url();

    bookProvider.set(reader());
    expect(url()).not.toBe(before);
    expect(url()).toBe(url());
  });
});

